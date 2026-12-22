// Plays a recorded run through the Unity synth and checks the signal: finite, audible, not clipping, reacting to play.
// usage: dotnet run -- <repo> [out.wav]
using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using Sandrider.Core;

const int Rate = 48000, Channels = 2;
string root = args[0];
var options = new JsonSerializerOptions { IncludeFields = true };
var tuning = JsonSerializer.Deserialize<Tuning>(File.ReadAllText(Path.Combine(root, "shared/tuning.json")), options)!;
using var golden = JsonDocument.Parse(File.ReadAllText(Path.Combine(root, "shared/golden-trace.json")));
var trace = golden.RootElement.GetProperty("traces")[0];
var toggles = trace.GetProperty("toggles").EnumerateArray().Select(t => t.GetInt32()).ToArray();

var sim = new SandriderSim(trace.GetProperty("seed").GetUInt32(), tuning);
var synth = new Synth(Rate);
int block = Rate / tuning.tickRate, ticks = golden.RootElement.GetProperty("ticks").GetInt32(), k = 0, events = 0;
var song = new float[ticks * block * Channels];
var buffer = new float[block * Channels];
double quiet = Rms(200);
synth.SetPlaying(true);
for (int i = 0; i < ticks; i++)
{
    if (k < toggles.Length && toggles[k] == i) { sim.Hold = !sim.Hold; k++; }
    sim.Step();
    foreach (var e in sim.Events) { synth.OnSimEvent(e, sim.Combo); events++; }
    sim.Events.Clear();
    synth.Track(sim);
    Array.Clear(buffer, 0, buffer.Length);
    synth.Render(buffer, Channels);
    buffer.CopyTo(song, i * buffer.Length);
}

double peak = song.Max(v => Math.Abs((double)v)), rms = Math.Sqrt(song.Average(v => (double)v * v)), dc = Math.Abs(song.Average(v => (double)v));
if (args.Length > 1) WriteWav(args[1]);
bool ok = song.All(float.IsFinite) && peak < 1 && rms > 0.03 && rms > quiet * 1.5 && dc < 0.02 && events > 0;
Console.WriteLine($"audio {(ok ? "ok" : "FAILED")}: {song.Length / Channels / Rate}s, {events} events, peak {peak:F2}, rms {rms:F3} (idle {quiet:F3}), dc {dc:F4}");
return ok ? 0 : 1;

double Rms(int blocks)
{
    double sum = 0;
    for (int i = 0; i < blocks; i++)
    {
        Array.Clear(buffer, 0, buffer.Length);
        synth.Render(buffer, Channels);
        sum += buffer.Sum(v => (double)v * v);
    }
    return Math.Sqrt(sum / (blocks * buffer.Length));
}

void WriteWav(string path)
{
    using var w = new BinaryWriter(File.Create(path));
    int bytes = song.Length * 2;
    w.Write("RIFF".Bytes()); w.Write(36 + bytes); w.Write("WAVEfmt ".Bytes()); w.Write(16); w.Write((short)1); w.Write((short)Channels);
    w.Write(Rate); w.Write(Rate * Channels * 2); w.Write((short)(Channels * 2)); w.Write((short)16); w.Write("data".Bytes()); w.Write(bytes);
    foreach (float v in song) w.Write((short)(Math.Clamp(v, -1, 1) * 32767));
}

static class Ascii
{
    public static byte[] Bytes(this string s) => System.Text.Encoding.ASCII.GetBytes(s);
}
