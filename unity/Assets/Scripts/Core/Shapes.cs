using System;
using System.Numerics;

namespace Sandrider.Core
{
    /// <summary>
    /// Every procedural shape in the game, from the same formulas as
    /// preview-3d/src/world/meshes.ts. shared/golden-shapes.json holds the
    /// measurements both sides must match.
    /// </summary>
    public static class Shapes
    {
        private const double Tau = Math.PI * 2;

        private static Vector3 V(double x, double y, double z) => new Vector3((float)x, (float)y, (float)z);
        private static double Gauss(double x, double w) => Math.Exp(-(x / w) * (x / w));
        private static double Wrap(double a) => Math.Atan2(Math.Sin(a), Math.Cos(a));

        public static MeshData Surface(int cols, int rows, Func<double, double, Vector3> f, double us = 1, double vs = 1, bool wrap = false, Func<double, int, float> glow = null)
        {
            var m = new MeshData();
            for (int r = 0; r <= rows; r++)
            {
                for (int c = 0; c <= cols; c++)
                {
                    double u = (double)c / cols, v = (double)r / rows;
                    m.Vertex(f(u, v), (float)(u * us), (float)(v * vs), glow == null ? 0 : glow(u, r));
                }
            }
            int w = cols + 1;
            for (int r = 0; r < rows; r++)
            {
                for (int c = 0; c < cols; c++)
                {
                    int a = r * w + c;
                    if (wrap)
                    {
                        m.Triangle(a, a + w, a + 1);
                        m.Triangle(a + 1, a + w, a + w + 1);
                    }
                    else
                    {
                        m.Triangle(a, a + 1, a + w);
                        m.Triangle(a + 1, a + w + 1, a + w);
                    }
                }
            }
            if (wrap) for (int r = 0; r <= rows; r++) m.Seam(r * w, r * w + cols);
            return m;
        }

        /// <summary>Radius multiplier around the body: keeled back, flared flanks, flat belly.</summary>
        public static double BodySection(double a)
        {
            double w = Math.Abs(Wrap(a));
            return 1 + 0.2 * Gauss(w, 0.2) + 0.16 * Gauss(w - 1.75, 0.26) - 0.14 * Gauss(w - Math.PI, 0.7) + 0.045 * Math.Abs(Math.Cos(a * 4.5));
        }

        /// <summary>Body thickness from neck (0) to tail (1).</summary>
        public static double BodyRadius(double s)
        {
            double neck = 0.86 + 0.16 * Math.Min(1, s / 0.14);
            double taper = s < 0.42 ? 1 : 1 - Math.Pow((s - 0.42) / 0.58, 1.35) * 0.86;
            return 1.5 * neck * taper;
        }

        private static readonly double[,] RingProfile =
        {
            { 0.62, 0.7 }, { 0.5, 0.82 }, { 0.34, 0.92 }, { 0.12, 1.0 }, { -0.12, 1.06 }, { -0.34, 1.12 },
            { -0.52, 1.19 }, { -0.6, 1.2 }, { -0.62, 1.15 }, { -0.52, 1.04 }, { -0.3, 0.94 }, { -0.1, 0.86 },
        };

        public static MeshData Ring()
        {
            const int rows = 11;
            return Surface(54, rows, (u, v) =>
            {
                int i = (int)Math.Round(v * rows);
                double a = u * Tau;
                double scallop = i >= 5 && i <= 9 ? 0.1 * Math.Abs(Math.Cos(a * 4.5)) : 0;
                double rad = RingProfile[i, 1] * BodySection(a);
                return V(RingProfile[i, 0] - scallop, Math.Cos(a) * rad, Math.Sin(a) * rad);
            }, 2, 0.5, true, (u, r) =>
            {
                double lateral = Gauss(Math.Abs(Wrap(u * Tau)) - 1.4, 0.13);
                return (float)((r <= 1 ? 0.85 : r == 2 ? 0.25 : 0) + (r >= 3 && r <= 5 ? lateral * 0.7 : 0));
            });
        }

        public static MeshData Blade(double length, double chord, double sweep, double thick)
        {
            return Surface(16, 8, (u, v) =>
            {
                double a = u * Tau;
                double c = chord * Math.Pow(1 - v, 0.75) * 0.5 + 0.012;
                return V(Math.Cos(a) * c - sweep * v * v, length * v, Math.Sin(a) * thick * (1 - v * 0.9));
            }, 1, 1, true);
        }

        private const double JawHalf = Math.PI / 5 * 1.04;
        private const double JawLength = 2.5;

        private static double JawRadius(double s)
        {
            return 1.02 * Math.Pow(Math.Max(0, 1 - s), 0.62) * (1 + 0.22 * Math.Sin(s * Math.PI));
        }

        /// <summary>One of five jaw plates; hinge at the origin, +y outward.</summary>
        public static MeshData Jaw()
        {
            return Surface(16, 14, (u, s) =>
            {
                bool outer = u < 0.5;
                double t = outer ? u * 4 - 1 : 3 - u * 4;
                double a = t * JawHalf * (1 - 0.12 * s);
                double keel = outer ? 0.16 * Gauss(t, 0.3) * (1 - s) : 0;
                double rad = JawRadius(s) + (outer ? 0.17 * (1 - 0.55 * s) : 0) + keel;
                return V(JawLength * s, Math.Cos(a) * rad - 1.02, Math.Sin(a) * rad);
            });
        }

        public static MeshData JawTeeth()
        {
            var m = new MeshData();
            for (int row = 0; row < 5; row++)
            {
                double s = 0.1 + row * 0.165;
                for (int k = -2; k <= 2; k++)
                {
                    float h = (float)(0.42 - row * 0.045);
                    m.Add(Cone(0.075f, h, 6).Move(0, h / 2, 0).RotZ(0.5).RotX(Math.PI)
                        .Move(0, (float)JawRadius(s) + 0.03f, 0).RotX(k / 2.0 * JawHalf * 0.8).Move((float)(JawLength * s), -1.02f, 0));
                }
            }
            return m;
        }

        public static MeshData ThroatTeeth()
        {
            var m = new MeshData();
            for (int ring = 0; ring < 4; ring++)
            {
                int n = 22 - ring * 3;
                for (int i = 0; i < n; i++)
                {
                    float h = 0.4f - ring * 0.04f;
                    m.Add(Cone(0.065f, h, 5).Move(0, h / 2, 0).RotX(Math.PI).RotZ(-0.45).Move(0, 0.98f - ring * 0.17f, 0)
                        .RotX((i + ring % 2 * 0.5) / n * Tau).Move(0.05f - ring * 0.3f, 0, 0));
                }
            }
            return m;
        }

        public static MeshData Skull()
        {
            return Surface(54, 16, (u, v) =>
            {
                double a = u * Tau;
                double swell = 1.02 + 0.26 * Math.Sin(Math.Min(1, v * 1.25) * Math.PI * 0.75);
                double lip = v < 0.08 ? -0.1 * (1 - v / 0.08) : 0;
                double brow = 0.3 * Gauss(Wrap(a), 0.5) * Gauss(v - 0.3, 0.25);
                double rad = (swell + lip + brow) * (0.5 + 0.5 * BodySection(a));
                return V(0.55 - v * 2.7 + 0.4 * brow, Math.Cos(a) * rad, Math.Sin(a) * rad);
            }, 2, 1.2, true);
        }

        public static MeshData Horn(double length, double thick)
        {
            return Surface(12, 18, (u, v) =>
            {
                double a = u * Tau;
                double r = thick * Math.Pow(1 - v, 0.8) * (1 + 0.1 * Math.Sin(v * 44)) + 0.01;
                return V(-length * v + Math.Cos(a) * r * 0.3, length * 0.42 * Math.Sin(v * 1.9) + Math.Cos(a) * r, Math.Sin(a) * r);
            }, 1, 3, true);
        }

        /// <summary>Columnar basalt whose silhouette follows the hazard's collision trapezoid.</summary>
        public static MeshData Basalt(uint seed, double halfW, double halfTop, double bottom, double top)
        {
            var rng = new Rng(seed);
            var m = new MeshData();
            double cell = Math.Max(1.25, halfW / 7.5);
            const double depth = 13;
            double span = top - bottom;
            int nx = (int)Math.Ceiling(halfW / cell);
            for (int ix = -nx; ix <= nx; ix++)
            {
                for (int iz = -(int)Math.Ceiling(depth / (cell * 0.87)); iz <= 3; iz++)
                {
                    double x = (ix + Math.Abs(iz) % 2 * 0.5) * cell + rng.Range(-0.1, 0.1);
                    double z = iz * cell * 0.87 + rng.Range(-0.1, 0.1);
                    if (z > 2.9) continue;
                    double back = z < 0 ? z / depth * (z / depth) : 0;
                    double ax = Math.Abs(x) / (1 - 0.35 * back);
                    if (ax > halfW + 0.3) continue;
                    double slope = ax <= halfTop ? 1 : 1 - (ax - halfTop) / Math.Max(0.01, halfW - halfTop + 0.3);
                    double h = Math.Min(top, bottom + span * Math.Pow(slope, 0.8)) - back * span * 0.25;
                    double cap = h - rng.Next() * Math.Min(1.6, span * 0.08);
                    if (cap < bottom + 1) continue;
                    double r = cell * 0.575 * rng.Range(0.94, 1.03);
                    double tilt = rng.Range(-0.22, 0.22);
                    double turn = rng.Range(-0.08, 0.08);
                    m.Add(Column(r, cap - bottom, tilt, ix, iz).RotY(turn).Move((float)x, (float)(bottom + (cap - bottom) / 2), (float)z));
                }
            }
            return m;
        }

        private static MeshData Column(double r, double height, double tilt, int ix, int iz)
        {
            var m = new MeshData();
            Vector3 P(int i, bool upper)
            {
                double a = i / 6.0 * Tau;
                double rr = upper ? r * 0.97 : r;
                double x = Math.Sin(a) * rr;
                return V(x, upper ? height / 2 + x * tilt : -height / 2, Math.Cos(a) * rr);
            }
            int Put(Vector3 p, double u) => m.Vertex(p, (float)(u * 0.9 + ix * 0.37), (float)((p.Y + iz * 3.1) * 0.13));
            for (int i = 0; i < 6; i++)
            {
                double u0 = i / 6.0, u1 = (i + 1) / 6.0;
                m.Triangle(Put(P(i, true), u0), Put(P(i, false), u0), Put(P(i + 1, true), u1));
                m.Triangle(Put(P(i, false), u0), Put(P(i + 1, false), u1), Put(P(i + 1, true), u1));
                m.Triangle(Put(V(0, height / 2, 0), 0.5), Put(P(i, true), 0.5 + 0.5 * Math.Cos(u0 * Tau)), Put(P(i + 1, true), 0.5 + 0.5 * Math.Cos(u1 * Tau)));
                m.Triangle(Put(V(0, -height / 2, 0), 0.5), Put(P(i + 1, false), 0.5 + 0.5 * Math.Cos(u1 * Tau)), Put(P(i, false), 0.5 + 0.5 * Math.Cos(u0 * Tau)));
            }
            return m;
        }

        public static MeshData Box(float w, float h, float d, float x, float y, float z, double rz = 0)
        {
            var m = new MeshData();
            var half = new Vector3(w, h, d) * 0.5f;
            Vector3[] normals = { Vector3.UnitX, -Vector3.UnitX, Vector3.UnitY, -Vector3.UnitY, Vector3.UnitZ, -Vector3.UnitZ };
            foreach (var n in normals)
            {
                var s = Math.Abs(n.Y) > 0.5f ? Vector3.UnitX : Vector3.UnitY;
                var t = Vector3.Cross(n, s);
                int Corner(float a, float b)
                {
                    var p = (n + s * a + t * b) * half;
                    var uv = Math.Abs(n.X) > 0.5f ? new Vector2(p.Z, p.Y) : Math.Abs(n.Y) > 0.5f ? new Vector2(p.X, p.Z) : new Vector2(p.X, p.Y);
                    return m.Vertex(p, uv.X * 0.12f, uv.Y * 0.12f);
                }
                int a0 = Corner(-1, -1), a1 = Corner(1, -1), a2 = Corner(1, 1), a3 = Corner(-1, 1);
                m.Triangle(a0, a1, a2);
                m.Triangle(a0, a2, a3);
            }
            if (rz != 0) m.RotZ(rz);
            return m.Move(x, y, z);
        }

        /// <summary>Capped frustum along y; r0 is the top radius.</summary>
        public static MeshData Cylinder(float r0, float r1, float h, int seg = 18)
        {
            var m = new MeshData();
            int side = m.Positions.Count;
            for (int i = 0; i <= seg; i++)
            {
                double a = (double)i / seg * Tau;
                m.Vertex(V(Math.Sin(a) * r0, h / 2, Math.Cos(a) * r0), (float)i / seg, 1);
                m.Vertex(V(Math.Sin(a) * r1, -h / 2, Math.Cos(a) * r1), (float)i / seg, 0);
            }
            for (int i = 0; i < seg; i++)
            {
                int a = side + i * 2;
                if (r0 > 0) m.Triangle(a, a + 1, a + 2);
                m.Triangle(a + 1, a + 3, a + 2);
            }
            m.Seam(side, side + seg * 2);
            m.Seam(side + 1, side + seg * 2 + 1);
            foreach (bool upper in new[] { true, false })
            {
                float r = upper ? r0 : r1;
                if (r <= 0) continue;
                float y = upper ? h / 2 : -h / 2;
                int c = m.Vertex(new Vector3(0, y, 0), 0.5f, 0.5f);
                for (int i = 0; i <= seg; i++)
                {
                    double a = (double)i / seg * Tau;
                    m.Vertex(V(Math.Sin(a) * r, y, Math.Cos(a) * r), (float)(0.5 + 0.5 * Math.Cos(a)), (float)(0.5 + 0.5 * Math.Sin(a)));
                }
                for (int i = 1; i <= seg; i++)
                {
                    if (upper) m.Triangle(c, c + i, c + i + 1);
                    else m.Triangle(c, c + i + 1, c + i);
                }
            }
            return m;
        }

        public static MeshData Cone(float r, float h, int seg) => Cylinder(0, r, h, seg);

        private static MeshData Cyl(float r0, float r1, float h, float x, float y, float z, char axis = 'y', int seg = 18)
        {
            var m = Cylinder(r0, r1, h, seg);
            if (axis == 'x') m.RotZ(Math.PI / 2);
            if (axis == 'z') m.RotX(Math.PI / 2);
            return m.Move(x, y, z);
        }

        /// <summary>Sphere patch; phi sweeps around y, theta runs from the top pole.</summary>
        public static MeshData Sphere(float r, int cols, int rows, double phi0 = 0, double phiLen = Tau, double th0 = 0, double thLen = Math.PI)
        {
            return Surface(cols, rows, (u, v) =>
            {
                double p = phi0 + u * phiLen, t = th0 + v * thLen;
                return V(-r * Math.Cos(p) * Math.Sin(t), r * Math.Cos(t), r * Math.Sin(p) * Math.Sin(t));
            }, 1, 1, true);
        }

        public static MeshData Limb(Vector3 a, Vector3 b, float r)
        {
            float len = Vector3.Distance(a, b);
            var dir = Vector3.Normalize(b - a);
            var side = Vector3.Normalize(Vector3.Cross(dir, Math.Abs(dir.Z) < 0.9f ? Vector3.UnitZ : Vector3.UnitX));
            var other = Vector3.Cross(dir, side);
            const int rows = 9;
            return Surface(10, rows, (u, v) =>
            {
                int i = (int)Math.Round(v * rows);
                bool cap = i <= rows / 2;
                double t = (cap ? i / 4.0 - 1 : (i - 5) / 4.0) * Math.PI / 2;
                double along = Math.Sin(t) * r + (cap ? 0 : len);
                double rad = Math.Cos(t) * r;
                return a + dir * (float)along + side * (float)(Math.Cos(u * Tau) * rad) - other * (float)(Math.Sin(u * Tau) * rad);
            }, 1, 1, true);
        }

        public static MeshData DredgerHull()
        {
            return Box(11.5f, 2.6f, 7.2f, 0.4f, 3.1f, -1)
                .Add(Box(8.2f, 2.3f, 6.2f, 1.4f, 5.4f, -1))
                .Add(Box(3.0f, 2.6f, 4.6f, 3.6f, 7.1f, -1.2f))
                .Add(Box(4.4f, 1.0f, 6.6f, -4.6f, 4.7f, -1, 0.42))
                .Add(Box(1.0f, 3.4f, 7.6f, -0.6f, 4.6f, -1, -0.18))
                .Add(Box(1.0f, 3.4f, 7.6f, 2.4f, 4.6f, -1, -0.18))
                .Add(Box(5.4f, 0.7f, 1.1f, -5.4f, 3.3f, 2.2f, 0.16))
                .Add(Box(5.4f, 0.7f, 1.1f, -5.4f, 3.3f, -4.2f, 0.16))
                .Add(Cyl(0.5f, 0.65f, 2.6f, 0.2f, 7.4f, -2.8f))
                .Add(Cyl(0.5f, 0.65f, 2.1f, 1.5f, 7.2f, -2.8f));
        }

        public static MeshData DredgerDark()
        {
            var m = new MeshData();
            foreach (float z in new[] { 2.3f, -4.3f })
            {
                m.Add(Box(11.2f, 1.5f, 1.7f, 0.6f, 1.05f, z));
                for (int i = 0; i < 7; i++) m.Add(Cyl(0.72f, 0.72f, 1.9f, -4.4f + i * 1.65f, 0.8f, z, 'z'));
            }
            return m.Add(Box(2.3f, 0.75f, 0.3f, -2.9f, 5.9f, 2.25f)).Add(Box(4.6f, 0.5f, 0.2f, 1.8f, 5.6f, 2.16f));
        }

        public static MeshData DredgerLamps()
        {
            return Box(0.3f, 0.28f, 0.5f, -6.5f, 4.0f, 1.4f).Add(Box(0.3f, 0.28f, 0.5f, -6.5f, 4.0f, -3.4f)).Add(Box(1.9f, 0.3f, 0.1f, -2.9f, 5.95f, 2.42f));
        }

        public static MeshData TreadPad() => Box(0.62f, 0.2f, 2.0f, 0, 0, 0).Add(Box(0.14f, 0.2f, 2.0f, 0, 0.17f, 0));

        public static MeshData Drum()
        {
            var m = Cyl(1.25f, 1.25f, 7.0f, 0, 0, 0, 'z', 24);
            for (int r = 0; r < 7; r++)
                for (int i = 0; i < 9; i++)
                    m.Add(Box(0.7f, 0.34f, 0.5f, 1.5f, 0, -3 + r).RotZ((i / 9.0 + r * 0.04) * Tau));
            return m;
        }

        /// <summary>Position along the stadium-shaped track loop: x, y, angle.</summary>
        public static (double x, double y, double angle) TrackPoint(double u)
        {
            const double L = 9.9, R = 0.92, Arc = Math.PI * R;
            double d = u * (2 * L + 2 * Arc);
            if (d < L) return (-L / 2 + d, 0.86 + R, 0);
            d -= L;
            if (d < Arc) return (L / 2 + Math.Sin(d / R) * R, 0.86 + Math.Cos(d / R) * R, -d / R);
            d -= Arc;
            if (d < L) return (L / 2 - d, 0.86 - R, Math.PI);
            d -= L;
            return (-L / 2 - Math.Sin(d / R) * R, 0.86 - Math.Cos(d / R) * R, Math.PI - d / R);
        }

        public static MeshData MothcraftBody()
        {
            var m = new MeshData();
            void Blob(double x, double y, double sx, double sy, double sz) =>
                m.Add(Sphere(1, 20, 14).Scale((float)sx, (float)sy, (float)sz).Move((float)x, (float)y, 0));
            Blob(0, 0.15, 1.45, 0.95, 0.95);
            Blob(-1.35, -0.1, 0.75, 0.62, 0.66);
            for (int i = 0; i < 6; i++)
                Blob(1.2 + i * 0.52, 0.12 - 0.5 * Math.Sin(i * 0.21) * i * 0.32, 0.46 - i * 0.03, 0.55 - i * 0.065, 0.55 - i * 0.065);
            foreach (float z in new[] { -0.5f, 0.5f })
                for (int i = 0; i < 3; i++)
                    m.Add(Cyl(0.05f, 0.03f, 1.5f, 0, -0.7f, 0, 'y', 6).RotX(z > 0 ? -0.5 : 0.5).RotZ(-0.35 + i * 0.35).Move(-0.5f + i * 0.55f, -0.45f, z));
            return m;
        }

        public static MeshData MothWing(double span, double chord)
        {
            return Surface(14, 12, (u, v) =>
            {
                double lead = -chord * 0.35 + 0.55 * chord * v * v;
                double c = chord * (0.45 + 0.75 * Math.Sin(Math.Min(1, v * 1.15) * Math.PI * 0.8)) * (1 - 0.55 * Math.Pow(v, 5));
                double scallop = u > 0.95 ? 0.16 * Math.Abs(Math.Sin(v * Math.PI * 4)) : 0;
                return V(lead + (u - scallop) * c, 0.13 * Math.Sin(u * Math.PI) - 0.2 * v * v, span * v);
            });
        }

        public static MeshData Crystal()
        {
            var m = new MeshData();
            for (int i = 0; i < 4; i++)
            {
                double a = i * Math.PI / 2, b = a + Math.PI / 2;
                var p = V(Math.Cos(a) * 0.45, 0, -Math.Sin(a) * 0.45);
                var q = V(Math.Cos(b) * 0.45, 0, -Math.Sin(b) * 0.45);
                m.Triangle(m.Vertex(p, 0, 0), m.Vertex(q, 1, 0), m.Vertex(Vector3.UnitY, 0.5f, 1));
                m.Triangle(m.Vertex(q, 1, 0), m.Vertex(p, 0, 0), m.Vertex(-Vector3.UnitY, 0.5f, 1));
            }
            return m;
        }

        /// <summary>Open light cone hanging down from the origin; v is 1 at the lamp.</summary>
        public static MeshData Beam(float length, float radius)
        {
            return Surface(24, 1, (u, v) =>
            {
                double r = 0.15 + (radius - 0.15) * v;
                return V(Math.Cos(u * Tau) * r, -length * v, Math.Sin(u * Tau) * r);
            }, 1, 1, true);
        }

        public static MeshData RiderSuit()
        {
            var m = new MeshData();
            foreach (float s in new[] { 1f, -1f })
            {
                m.Add(Limb(V(-0.05, 0.95, 0.16 * s), V(0.24, 0.5, 0.42 * s), 0.14f));
                m.Add(Limb(V(0.24, 0.5, 0.42 * s), V(0, 0.06, 0.5 * s), 0.11f));
                m.Add(Limb(V(0.24, 1.56, 0.32 * s), V(0.52, 1.24, 0.42 * s), 0.095f));
                m.Add(Limb(V(0.52, 1.24, 0.42 * s), V(0.9, 1.3, 0.3 * s), 0.08f));
            }
            return m.Add(Limb(V(-0.05, 0.98, 0), V(0.22, 1.5, 0), 0.24f));
        }

        public static MeshData RiderPlate()
        {
            var m = Sphere(0.235f, 20, 16).Scale(1.12f, 1.05f, 0.95f).Move(0.36f, 1.94f, 0);
            m.Add(Cone(0.1f, 0.62f, 8).RotZ(1.25).Move(0.05f, 2.1f, 0));
            foreach (float z in new[] { 0.34f, -0.34f }) m.Add(Sphere(0.17f, 14, 10).Scale(1.1f, 0.75f, 1.1f).Move(0.2f, 1.62f, z));
            return m;
        }

        public static MeshData RiderVisor()
        {
            return Sphere(0.2f, 16, 8, -0.95, 1.9, 1.25, 0.42).RotY(Math.PI).Scale(1.2f, 1, 1).Move(0.39f, 1.93f, 0);
        }

        public static MeshData RiderSaddle()
        {
            return Cyl(0.62f, 0.78f, 0.2f, 0, 0, 0)
                .Add(Cyl(0.05f, 0.05f, 1.25f, 0.72f, 0.52f, 0.3f))
                .Add(Cyl(0.05f, 0.05f, 1.25f, 0.72f, 0.52f, -0.3f))
                .Add(Cyl(0.05f, 0.05f, 0.7f, 0.72f, 1.14f, 0, 'z'));
        }

        public static MeshData Hook()
        {
            const double big = 0.24, tube = 0.045;
            return Surface(18, 8, (u, v) =>
            {
                double a = u * Math.PI * 1.35, b = v * Tau;
                double r = big + tube * Math.Cos(b);
                return V(r * Math.Cos(a), r * Math.Sin(a), tube * Math.Sin(b));
            });
        }
    }
}
