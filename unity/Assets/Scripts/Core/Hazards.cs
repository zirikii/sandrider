using System;
using System.Collections.Generic;

namespace Sandrider.Core
{
    /// <summary>Ridge: basalt to clear from above. Shelf: buried basalt to stay above.</summary>
    public enum HazardKind { None, Ridge, Shelf, Dredger, Mothcraft }

    public sealed class Hazard
    {
        public int Id;
        public HazardKind Kind;
        public double X, Y;
        public double HalfW, HalfTop, Bottom, Top;
        public double Vx, Phase, BaseY;
        public double MinClearance = 1e9;
        public bool NearMissed;

        public static Hazard Create(int id, HazardKind kind, double x, DuneField dunes, ref Rng rng)
        {
            var h = new Hazard { Id = id, Kind = kind, X = x, Y = dunes.Height(x), Phase = rng.Range(0, Math.PI * 2) };
            switch (kind)
            {
                case HazardKind.Ridge:
                    h.HalfW = rng.Range(6, 8.5);
                    h.HalfTop = rng.Range(2, 3.2);
                    h.Bottom = -34;
                    h.Top = rng.Range(3.0, 6.0);
                    break;
                case HazardKind.Shelf:
                    h.HalfW = rng.Range(13.0, 19.0);
                    h.HalfTop = h.HalfW * 0.72;
                    h.Bottom = -40;
                    h.Top = -rng.Range(7, 8.5);
                    break;
                case HazardKind.Dredger:
                    h.HalfW = 7.6;
                    h.HalfTop = 6.2;
                    h.Bottom = -0.6;
                    h.Top = 8.6;
                    h.Vx = rng.Range(-3.2, -1.2);
                    break;
                case HazardKind.Mothcraft:
                    h.HalfW = 2.7;
                    h.HalfTop = 2.7;
                    h.BaseY = rng.Range(13.0, 20.0);
                    h.Vx = rng.Range(-5.0, -2.0);
                    h.Y += h.BaseY;
                    break;
                default:
                    throw new ArgumentOutOfRangeException(nameof(kind), kind, null);
            }
            return h;
        }

        public void Advance(double dt, DuneField dunes)
        {
            if (Vx == 0) return;
            X += Vx * dt;
            if (Kind == HazardKind.Mothcraft)
            {
                Phase += dt * 1.7;
                Y = dunes.Height(X) * 0.5 + BaseY + 2.2 * Math.Sin(Phase);
            }
            else
            {
                Y = dunes.Height(X);
            }
        }

        /// <summary>Signed distance from a point to the solid, negative inside.</summary>
        public double Distance(double px, double py)
        {
            double dx = px - X;
            double dy = py - Y;
            if (Kind == HazardKind.Mothcraft) return Math.Sqrt(dx * dx + dy * dy) - HalfW;
            double ax = Math.Abs(dx);
            double ex = HalfTop - HalfW;
            double ey = Top - Bottom;
            double len = Math.Sqrt(ex * ex + ey * ey);
            double side = (ax - HalfW) * (ey / len) + (dy - Bottom) * (-ex / len);
            double inside = Math.Max(side, Math.Max(dy - Top, Bottom - dy));
            if (inside <= 0) return inside;
            double u = ((ax - HalfW) * ex + (dy - Bottom) * ey) / (len * len);
            u = u < 0 ? 0 : u > 1 ? 1 : u;
            double sx = ax - (HalfW + ex * u);
            double sy = dy - (Bottom + ey * u);
            double d2 = sx * sx + sy * sy;
            if (ax <= HalfTop) d2 = Math.Min(d2, (dy - Top) * (dy - Top));
            if (ax <= HalfW) d2 = Math.Min(d2, (dy - Bottom) * (dy - Bottom));
            return Math.Sqrt(d2);
        }
    }

    public sealed class SpiceCloud
    {
        public int Id;
        public double X, Y;
        public bool Taken;
    }

    /// <summary>Deterministic course: placement depends only on the seed and distance.</summary>
    public sealed class CourseGenerator
    {
        private readonly Tuning t;
        private Rng rng;
        private double nextHazardX, nextSpiceX;
        private int nextId = 1;
        private HazardKind lastKind = HazardKind.None;

        public CourseGenerator(uint seed, Tuning tuning)
        {
            t = tuning;
            rng = new Rng(seed);
            nextHazardX = t.firstHazardX;
            nextSpiceX = t.firstLumenX;
        }

        public void Fill(double headX, DuneField dunes, List<Hazard> hazards, List<SpiceCloud> clouds)
        {
            while (nextHazardX < headX + t.spawnAhead)
            {
                double roll = rng.Next();
                var kind = roll < 0.3 ? HazardKind.Ridge : roll < 0.5 ? HazardKind.Shelf : roll < 0.77 ? HazardKind.Dredger : HazardKind.Mothcraft;
                if (kind == lastKind) kind = kind == HazardKind.Dredger ? HazardKind.Ridge : HazardKind.Dredger;
                lastKind = kind;
                hazards.Add(Hazard.Create(nextId++, kind, nextHazardX, dunes, ref rng));
                double ramp = Math.Min(1, nextHazardX / t.hazardGapRampMeters);
                double gap = t.hazardGapStart + (t.hazardGapEnd - t.hazardGapStart) * ramp;
                nextHazardX += gap * rng.Range(0.85, 1.3);
            }
            while (nextSpiceX < headX + t.spawnAhead)
            {
                double x = nextSpiceX;
                clouds.Add(new SpiceCloud { Id = nextId++, X = x, Y = dunes.Height(x) + rng.Range(8.0, 17.0) });
                nextSpiceX += rng.Range(t.lumenGapMin, t.lumenGapMax);
            }
        }
    }
}
