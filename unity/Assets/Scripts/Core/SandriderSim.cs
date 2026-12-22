using System;
using System.Collections.Generic;

namespace Sandrider.Core
{
    public enum SimEventType { Breach, Dive, Clean, Perfect, Sloppy, Spice, NearMiss, Crash, Restart }

    public readonly struct SimEvent
    {
        public readonly SimEventType Type;
        public readonly int Tick;
        public readonly double X, Y, Value;
        public readonly HazardKind Kind;

        public SimEvent(SimEventType type, int tick, double x, double y, double value, HazardKind kind)
        {
            Type = type;
            Tick = tick;
            X = x;
            Y = y;
            Value = value;
            Kind = kind;
        }
    }

    /// <summary>
    /// Fixed-tick arcade simulation in the x/y plane, with no engine dependency.
    /// Mirrors preview-3d/src/sim/sim.ts; both must reproduce shared/golden-trace.json.
    /// </summary>
    public sealed class SandriderSim
    {
        private const double Deg = 180 / Math.PI;
        private const double TrailStep = 0.35;

        public readonly Tuning T;
        public readonly List<Hazard> Hazards = new List<Hazard>();
        public readonly List<SpiceCloud> Clouds = new List<SpiceCloud>();
        public readonly List<SimEvent> Events = new List<SimEvent>();
        private readonly List<double> trail = new List<double>();
        private readonly uint seed;
        private CourseGenerator course;

        public DuneField Dunes { get; private set; }
        public int Tick { get; private set; }
        public int Run { get; private set; }
        public bool Crashed { get; private set; }
        public HazardKind CrashKind { get; private set; }
        public bool Hold { get; set; }
        public double X { get; private set; }
        public double Y { get; private set; }
        public double Vx { get; private set; }
        public double Vy { get; private set; }
        public double Pressure { get; private set; }
        public bool Airborne { get; private set; }
        public double AirTime { get; private set; }
        public double BoostTimer { get; private set; }
        public double TimeScale { get; private set; }
        public int Combo { get; private set; }
        public int BestCombo { get; private set; }
        public double Score { get; private set; }
        public double Best { get; set; }
        public double LastScore { get; private set; }

        private double crashTimer, slowmoTimer, hitStopTimer;

        public int Multiplier => 1 + Combo;
        public double Depth => Dunes.Height(X) - Y;

        public SandriderSim(uint seed, Tuning tuning)
        {
            this.seed = seed;
            T = tuning;
            StartRun();
        }

        private void StartRun()
        {
            uint runSeed = Rng.Mix(seed, (uint)(Run + 1));
            Dunes = new DuneField(runSeed, T);
            course = new CourseGenerator(Rng.Mix(runSeed, 77), T);
            Hazards.Clear();
            Clouds.Clear();
            Events.Clear();
            Crashed = false;
            CrashKind = HazardKind.None;
            crashTimer = 0;
            X = 0;
            Y = Dunes.Height(0) + 7;
            Vx = T.cruiseSpeed;
            Vy = 6;
            Pressure = 0;
            Airborne = true;
            AirTime = 0;
            BoostTimer = slowmoTimer = hitStopTimer = 0;
            TimeScale = 1;
            Combo = BestCombo = 0;
            Score = 0;
            trail.Clear();
            for (double d = T.segmentCount * T.segmentSpacing + 4; d >= 0; d -= TrailStep)
            {
                trail.Add(-d);
                trail.Add(Dunes.Height(-d) + 7 - d * 0.35);
            }
            course.Fill(0, Dunes, Hazards, Clouds);
        }

        private void Emit(SimEventType type, double value, HazardKind kind = HazardKind.None)
        {
            Events.Add(new SimEvent(type, Tick, X, Y, value, kind));
        }

        public void Step()
        {
            double real = 1.0 / T.tickRate;
            Tick++;

            if (Crashed)
            {
                TimeScale = 0;
                crashTimer -= real;
                if (crashTimer <= 1e-9)
                {
                    Run++;
                    StartRun();
                    Emit(SimEventType.Restart, LastScore);
                }
                return;
            }

            TimeScale = 1;
            if (slowmoTimer > 0)
            {
                slowmoTimer -= real;
                TimeScale = T.lumenSlowmoScale;
            }
            if (hitStopTimer > 0)
            {
                hitStopTimer -= real;
                TimeScale = T.hitStopScale;
            }
            double dt = real * TimeScale;

            Integrate(dt);
            CrossSurface();
            PushTrail();
            CollectSpice();
            Collide(dt);
            if (Crashed) return;

            course.Fill(X, Dunes, Hazards, Clouds);
            double cull = X - T.cullBehind;
            if (Hazards.Count > 0 && Hazards[0].X < cull) Hazards.RemoveAt(0);
            if (Clouds.Count > 0 && Clouds[0].X < cull) Clouds.RemoveAt(0);
        }

        private void Integrate(double dt)
        {
            double cruise = Math.Min(T.cruiseSpeedMax, T.cruiseSpeed + X * T.cruiseGainPerMeter);
            if (BoostTimer > 0) BoostTimer -= dt;
            double relax = BoostTimer > 0 ? T.speedRelax * 0.25 : T.speedRelax;
            Vx += (cruise - Vx) * relax * dt;
            Vx = Clamp(Vx, T.speedMin, T.speedMax);

            if (Airborne)
            {
                AirTime += dt;
                Vy -= (T.airGravity + (Hold ? T.airDiveAccel : 0)) * dt;
            }
            else
            {
                double depth = Math.Max(0, Depth);
                double ay;
                if (Hold)
                {
                    ay = -T.sandDigAccel - Vy * T.sandDigDrag;
                    Pressure = Math.Min(1, Pressure + T.pressureChargeRate * (0.35 + 0.65 * Math.Min(1, depth / T.maxDepth)) * dt);
                }
                else
                {
                    ay = T.sandRiseAccel + Pressure * T.sandPressureAccel - Vy * T.sandRiseDrag;
                    Pressure = Math.Max(0, Pressure - T.pressureLeakRate * dt);
                }
                if (depth > T.softFloorDepth)
                {
                    ay += (depth - T.softFloorDepth) * T.softFloorStiffness;
                    if (Vy < 0) ay -= Vy * T.softFloorDamping;
                }
                Vy += ay * dt;
            }
            Vy = Clamp(Vy, -T.verticalSpeedMax, T.verticalSpeedMax);

            double x0 = X;
            X += Vx * dt;
            Y += Vy * dt;
            Score += (X - x0) * T.scorePerMeter;

            double floor = Dunes.Height(X) - T.maxDepth;
            if (Y < floor)
            {
                Y = floor;
                if (Vy < 0) Vy = 0;
            }
        }

        private void CrossSurface()
        {
            double depth = Depth;
            if (Airborne)
            {
                if (depth <= 0) return;
                Airborne = false;
                double slope = Dunes.Slope(X);
                double angle = Math.Abs(Math.Atan2(Vy, Vx) - Math.Atan(slope)) * Deg;
                Emit(SimEventType.Dive, Math.Sqrt(Vx * Vx + Vy * Vy));
                if (AirTime >= T.minAirTime) GradeLanding(slope, angle);
                AirTime = 0;
                return;
            }
            if (depth >= 0) return;
            Airborne = true;
            AirTime = 0;
            double rise = Dunes.Slope(X);
            if (Vy > 0) Vy += Pressure * T.breachImpulse + Math.Max(0, rise) * Vx * T.breachSlopeGain;
            Pressure = 0;
            Emit(SimEventType.Breach, Vy);
        }

        private void GradeLanding(double slope, double angle)
        {
            if (slope <= -T.cleanMinDownSlope && angle <= T.cleanMaxAngleDeg)
            {
                bool perfect = angle <= T.perfectMaxAngleDeg;
                Combo = Math.Min(T.comboMax, Combo + 1);
                BestCombo = Math.Max(BestCombo, Combo);
                Vx = Math.Min(T.speedMax, Vx + (perfect ? T.perfectSpeedBoost : T.cleanSpeedBoost));
                Award(perfect ? SimEventType.Perfect : SimEventType.Clean, perfect ? T.scorePerfect : T.scoreClean);
            }
            else if (angle >= T.sloppyMinAngleDeg)
            {
                Combo = 0;
                Vx = Math.Max(T.speedMin, Vx * T.sloppySpeedKeep);
                Emit(SimEventType.Sloppy, angle);
            }
        }

        private void Award(SimEventType type, double basePoints, HazardKind kind = HazardKind.None)
        {
            double points = basePoints * Multiplier;
            Score += points;
            Emit(type, points, kind);
        }

        private void CollectSpice()
        {
            double reach = T.lumenRadius + T.headRadius;
            foreach (var c in Clouds)
            {
                if (c.Taken) continue;
                double dx = c.X - X;
                double dy = c.Y - Y;
                if (dx * dx + dy * dy > reach * reach) continue;
                c.Taken = true;
                Vx = Math.Min(T.speedMax, Vx + T.lumenSpeedBoost);
                BoostTimer = T.lumenBoostTime;
                slowmoTimer = T.lumenSlowmoTime;
                Award(SimEventType.Spice, T.scoreLumen);
            }
        }

        private void Collide(double dt)
        {
            foreach (var h in Hazards)
            {
                h.Advance(dt, Dunes);
                if (Math.Abs(h.X - X) > 40) continue;
                double clearance = h.Distance(X, Y) - T.headRadius;
                if (clearance <= 0)
                {
                    Crash(h.Kind);
                    return;
                }
                if (clearance < h.MinClearance)
                {
                    h.MinClearance = clearance;
                }
                else if (!h.NearMissed && X > h.X && h.MinClearance < T.nearMissDistance && clearance > h.MinClearance + 0.15)
                {
                    h.NearMissed = true;
                    hitStopTimer = T.hitStopTime;
                    Award(SimEventType.NearMiss, T.scoreNearMiss, h.Kind);
                }
            }
        }

        private void Crash(HazardKind kind)
        {
            Crashed = true;
            CrashKind = kind;
            crashTimer = T.restartDelay;
            LastScore = Score;
            Best = Math.Max(Best, Score);
            Emit(SimEventType.Crash, Score, kind);
        }

        private void PushTrail()
        {
            int n = trail.Count;
            double dx = X - trail[n - 2];
            double dy = Y - trail[n - 1];
            if (dx * dx + dy * dy < TrailStep * TrailStep) return;
            trail.Add(X);
            trail.Add(Y);
            int max = (int)Math.Ceiling((T.segmentCount * T.segmentSpacing + 6) / TrailStep) * 2;
            if (trail.Count > max * 2) trail.RemoveRange(0, trail.Count - max);
        }

        /// <summary>Positions along the path behind the head, by arc length. outXY receives x, y pairs.</summary>
        public void SampleBody(double[] distances, double[] outXY)
        {
            int i = trail.Count - 2;
            double px = X, py = Y, walked = 0;
            for (int s = 0; s < distances.Length; s++)
            {
                double target = distances[s];
                while (true)
                {
                    if (i < 0)
                    {
                        outXY[s * 2] = px - (target - walked);
                        outXY[s * 2 + 1] = py;
                        break;
                    }
                    double dx = trail[i] - px;
                    double dy = trail[i + 1] - py;
                    double len = Math.Sqrt(dx * dx + dy * dy);
                    if (walked + len >= target && len > 1e-9)
                    {
                        double u = (target - walked) / len;
                        outXY[s * 2] = px + dx * u;
                        outXY[s * 2 + 1] = py + dy * u;
                        break;
                    }
                    walked += len;
                    px = trail[i];
                    py = trail[i + 1];
                    i -= 2;
                }
            }
        }

        private static double Clamp(double v, double lo, double hi)
        {
            return v < lo ? lo : v > hi ? hi : v;
        }
    }
}
