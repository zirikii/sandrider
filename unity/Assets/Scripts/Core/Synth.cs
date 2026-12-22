using System;
using System.Collections.Concurrent;

namespace Sandrider.Core
{
    /// <summary>
    /// Synthesises the whole soundtrack on the audio thread: sub-bass rumble, wind,
    /// a filtered pad, and percussion that layers up with the combo. No samples.
    /// Track and OnSimEvent run on the game thread, Render on the audio thread.
    /// </summary>
    public sealed class Synth
    {
        private const double Root = 36.71;
        private static readonly int[] Scale = { 0, 1, 5, 7, 8, 12, 13, 17 };

        private enum Wave { Sine, Triangle, Square, Saw, Noise }
        private enum Filter { None, Low, Band, High }

        private struct Voice
        {
            public Wave Wave;
            public Filter Filter;
            public double F0, F1, Length, Volume, Delay;
            public double Age, Phase, Low, Band;
        }

        private readonly ConcurrentQueue<Voice> incoming = new ConcurrentQueue<Voice>();
        private readonly Voice[] voices = new Voice[48];
        private readonly bool[] active = new bool[48];
        private readonly double rate;
        private uint noise = 0x1234567;
        private double rumble, rumbleTone, wind, padOpen, subPhase, rumbleLow, windLow, windBand, padLow, padBand, beatClock;
        private readonly double[] padPhase = new double[4];
        private int step;

        private volatile bool playing;
        private volatile float targetRumble, targetTone = 90, targetWind, targetPad = 240;
        private volatile int combo;

        public Synth(int sampleRate)
        {
            rate = sampleRate;
        }

        public void SetPlaying(bool on) => playing = on;

        public void Track(SandriderSim sim)
        {
            float deep = (float)Math.Max(0, Math.Min(1, sim.Depth / 12)), pressure = (float)sim.Pressure;
            targetRumble = sim.Airborne ? 0.03f : 0.2f + deep * 0.4f + pressure * 0.2f;
            targetTone = 150 - deep * 80 + pressure * 60;
            targetWind = sim.Airborne ? Math.Min(0.22f, (float)sim.Vx / 260) : 0.015f;
            targetPad = (220 + sim.Combo * 190) * (sim.Airborne ? 1.5f : 0.7f);
            combo = sim.Combo;
        }

        public void OnSimEvent(SimEvent e, int currentCombo)
        {
            switch (e.Type)
            {
                case SimEventType.Breach:
                    Burst(Filter.Low, 2600, 160, 1.1, Math.Min(0.9, e.Value / 45));
                    Tone(Wave.Sine, 95, 28, 0.7, 0.7);
                    break;
                case SimEventType.Dive:
                    Burst(Filter.Low, 900, 70, 0.55, 0.5);
                    Tone(Wave.Sine, 70, 24, 0.45, 0.6);
                    break;
                case SimEventType.Clean:
                case SimEventType.Perfect:
                    for (int i = 0; i < (e.Type == SimEventType.Perfect ? 4 : 2); i++) Tone(Wave.Triangle, Note(currentCombo + i * 2), Note(currentCombo + i * 2), 0.5, 0.2, i * 0.06);
                    break;
                case SimEventType.Lumen:
                    for (int i = 0; i < 6; i++) Tone(Wave.Sine, Note(i) * 2, Note(i) * 2.02, 0.7, 0.13, i * 0.045);
                    break;
                case SimEventType.NearMiss:
                    Burst(Filter.Band, 5200, 700, 0.3, 0.6);
                    Tone(Wave.Square, 1900, 420, 0.12, 0.09);
                    break;
                case SimEventType.Sloppy:
                    Burst(Filter.Low, 500, 60, 0.4, 0.7);
                    break;
                case SimEventType.Crash:
                    Burst(Filter.Low, 5000, 90, 0.7, 1);
                    Tone(Wave.Saw, 130, 22, 0.6, 0.6);
                    break;
                case SimEventType.Restart:
                    Tone(Wave.Triangle, 110, 220, 0.2, 0.2);
                    break;
                default:
                    throw new ArgumentOutOfRangeException(nameof(e), e.Type, null);
            }
        }

        private static double Semi(double n) => Math.Pow(2, n / 12);
        private static double Note(int n) => Root * 8 * Semi(Scale[n % Scale.Length]);

        private void Tone(Wave w, double f0, double f1, double length, double volume, double delay = 0)
        {
            incoming.Enqueue(new Voice { Wave = w, F0 = f0, F1 = f1, Length = length, Volume = volume, Delay = delay });
        }

        private void Burst(Filter f, double f0, double f1, double length, double volume, double delay = 0)
        {
            incoming.Enqueue(new Voice { Wave = Wave.Noise, Filter = f, F0 = f0, F1 = f1, Length = length, Volume = volume, Delay = delay });
        }

        private double White()
        {
            noise ^= noise << 13;
            noise ^= noise >> 17;
            noise ^= noise << 5;
            return noise / 2147483648.0 - 1;
        }

        /// <summary>Chamberlin state-variable filter; returns the band output, low stays in the reference.</summary>
        private double Svf(double input, double freq, double q, ref double low, ref double band, out double high)
        {
            double f = 2 * Math.Sin(Math.PI * Math.Min(freq, rate / 6.5) / rate);
            low += f * band;
            high = input - low - q * band;
            band += f * high;
            return band;
        }

        private void Sequence()
        {
            int s = step++ % 16;
            if (s == 0 || s == 6 || s == 10) Tone(Wave.Sine, 120, 36, 0.28, 0.55);
            if (combo >= 1 && s % 4 == 2) Burst(Filter.High, 7000, 5000, 0.05, 0.13);
            if (combo >= 2 && (s == 4 || s == 12)) Burst(Filter.Band, 1500, 600, 0.16, 0.36);
            if (combo >= 3 && s % 2 == 0)
            {
                double f = Root * 4 * Semi(Scale[s * 3 % 8]);
                Tone(Wave.Saw, f, f, 0.13, 0.06);
            }
            if (combo >= 5 && s % 2 == 1) Burst(Filter.High, 9000, 8000, 0.03, 0.09);
        }

        private void Admit()
        {
            while (incoming.TryDequeue(out var v))
            {
                int slot = Array.IndexOf(active, false);
                if (slot < 0) return;
                voices[slot] = v;
                active[slot] = true;
            }
        }

        private double Sample(ref Voice v, out bool done)
        {
            done = false;
            double dt = 1 / rate;
            if (v.Delay > 0)
            {
                v.Delay -= dt;
                return 0;
            }
            double u = v.Age / v.Length;
            if (u >= 1)
            {
                done = true;
                return 0;
            }
            double freq = v.F0 * Math.Pow(v.F1 / v.F0, u);
            double gain = v.Volume * Math.Pow(0.0001 / v.Volume, u);
            v.Age += dt;
            v.Phase += freq * dt;
            v.Phase -= Math.Floor(v.Phase);
            switch (v.Wave)
            {
                case Wave.Sine: return Math.Sin(v.Phase * Math.PI * 2) * gain;
                case Wave.Triangle: return (4 * Math.Abs(v.Phase - 0.5) - 1) * gain;
                case Wave.Square: return (v.Phase < 0.5 ? 1 : -1) * gain;
                case Wave.Saw: return (v.Phase * 2 - 1) * gain;
                case Wave.Noise:
                    double band = Svf(White(), freq, 1.2, ref v.Low, ref v.Band, out double high);
                    return (v.Filter == Filter.Low ? v.Low : v.Filter == Filter.High ? high : band) * gain;
                default: throw new ArgumentOutOfRangeException(nameof(v), v.Wave, null);
            }
        }

        /// <summary>Adds the next interleaved block to <paramref name="data"/>.</summary>
        public void Render(float[] data, int channels)
        {
            double k = 1 - Math.Exp(-1 / (rate * 0.08));
            for (int i = 0; i < data.Length; i += channels)
            {
                bool on = playing;
                rumble += ((on ? targetRumble : 0.05) - rumble) * k;
                rumbleTone += (targetTone - rumbleTone) * k;
                wind += ((on ? targetWind : 0.05) - wind) * k;
                padOpen += (targetPad - padOpen) * k;
                if (on)
                {
                    beatClock -= 1 / rate;
                    if (beatClock <= 0)
                    {
                        beatClock += 60.0 / (108 + combo * 3) / 4;
                        Sequence();
                    }
                }
                Admit();

                rumbleLow += (White() - rumbleLow) * (1 - Math.Exp(-2 * Math.PI * rumbleTone / rate));
                subPhase = (subPhase + Root / rate) % 1;
                double mix = (rumbleLow * 2 + Math.Sin(subPhase * Math.PI * 2)) * rumble;
                mix += Svf(White(), 900, 1.6, ref windLow, ref windBand, out _) * wind;
                double saw = 0;
                for (int p = 0; p < 4; p++)
                {
                    double semis = p == 0 ? 12 : p == 1 ? 12.08 : p == 2 ? 19 : 24.05;
                    padPhase[p] = (padPhase[p] + Root * Semi(semis) / rate) % 1;
                    saw += padPhase[p] * 2 - 1;
                }
                Svf(saw, padOpen, 0.35, ref padLow, ref padBand, out _);
                mix += padLow * 0.055;

                for (int s = 0; s < voices.Length; s++)
                {
                    if (!active[s]) continue;
                    mix += Sample(ref voices[s], out bool done);
                    if (done) active[s] = false;
                }
                float sample = (float)Math.Tanh(mix * 0.55);
                for (int c = 0; c < channels; c++) data[i + c] += sample;
            }
        }
    }
}
