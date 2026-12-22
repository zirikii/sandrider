using System;

namespace Sandrider.Core
{
    /// <summary>
    /// Dune surface. Height(x) is the profile the physics rides on; Height3(x, z)
    /// extends it into depth, where negative z is away from the camera.
    /// Immutable, so terrain chunks can be sampled from worker threads.
    /// </summary>
    public sealed class DuneField
    {
        private const double Tau = Math.PI * 2;
        private readonly Tuning t;
        private readonly double p0, p1, p2, p3;

        public DuneField(uint seed, Tuning tuning)
        {
            t = tuning;
            var rng = new Rng(seed);
            p0 = rng.Range(0, Tau);
            p1 = rng.Range(0, Tau);
            p2 = rng.Range(0, Tau);
            p3 = rng.Range(0, Tau);
        }

        public double Height(double x)
        {
            double longWave = Math.Sin(x * Tau / t.duneLongWave + p0);
            double swell = 0.82 + 0.18 * Math.Sin(x * Tau / 523 + p3);
            double a = x * Tau / t.duneMainWave + p1;
            double main = Math.Sin(a - t.duneMainSkew * Math.Sin(a + 0.6));
            double minor = Math.Sin(x * Tau / t.duneMinorWave + p2);
            return t.duneLongAmp * longWave + t.duneMainAmp * swell * main + t.duneMinorAmp * minor;
        }

        public double Slope(double x)
        {
            const double e = 0.05;
            return (Height(x + e) - Height(x - e)) / (2 * e);
        }

        public double Height3(double x, double z)
        {
            double az = Math.Abs(z);
            double shift = z * 0.42 + 11 * (Math.Sin(z * 0.023 + 1.3) - Math.Sin(1.3));
            double far = Smooth01((az - 18) / 200);
            double rise = far * (7 + 9 * Math.Sin(x * 0.0113 + z * 0.017 + p2) + 5 * Math.Sin(x * 0.021 - z * 0.031 + p3));
            return Height(x + shift) * (1 + 0.35 * far) + rise;
        }

        /// <summary>Distant ranges: the near dunes swelling into tall ridgelines.</summary>
        public double FarHeight(double x, double z)
        {
            double k = Smooth01((-z - 200) / 800);
            double range = 44 * Math.Pow(0.5 + 0.5 * Math.Sin(x * 0.0061 + z * 0.0043), 1.6) + 26 * Math.Sin(x * 0.0023 - z * 0.0067) + 18;
            return Height3(x, z) * (1 + k * 0.8) + range * k;
        }

        public static double Smooth01(double v)
        {
            double c = v < 0 ? 0 : v > 1 ? 1 : v;
            return c * c * (3 - 2 * c);
        }
    }
}
