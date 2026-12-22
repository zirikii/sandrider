using System;
using System.Collections.Generic;
using System.Numerics;

namespace Sandrider.Core
{
    /// <summary>
    /// Engine-free mesh under construction, in the preview's right-handed axes
    /// (+x travel, +y up, +z toward the camera). PbrMeshFactory converts to Unity.
    /// </summary>
    public sealed class MeshData
    {
        public readonly List<Vector3> Positions = new List<Vector3>();
        public readonly List<Vector2> Uvs = new List<Vector2>();
        /// <summary>Per-vertex glow, 0..1.</summary>
        public readonly List<float> Glow = new List<float>();
        public readonly List<int> Indices = new List<int>();
        private readonly List<(int a, int b)> seams = new List<(int, int)>();

        public int Vertex(Vector3 p, float u, float v, float glow = 0)
        {
            Positions.Add(p);
            Uvs.Add(new Vector2(u, v));
            Glow.Add(glow);
            return Positions.Count - 1;
        }

        public void Triangle(int a, int b, int c)
        {
            Indices.Add(a);
            Indices.Add(b);
            Indices.Add(c);
        }

        /// <summary>Two coincident vertices whose normals should be averaged.</summary>
        public void Seam(int a, int b)
        {
            seams.Add((a, b));
        }

        public MeshData Add(MeshData other)
        {
            int n = Positions.Count;
            Positions.AddRange(other.Positions);
            Uvs.AddRange(other.Uvs);
            Glow.AddRange(other.Glow);
            foreach (int i in other.Indices) Indices.Add(i + n);
            foreach (var s in other.seams) seams.Add((s.a + n, s.b + n));
            return this;
        }

        public MeshData Map(Func<Vector3, Vector3> f)
        {
            for (int i = 0; i < Positions.Count; i++) Positions[i] = f(Positions[i]);
            return this;
        }

        public MeshData Move(float x, float y, float z)
        {
            var d = new Vector3(x, y, z);
            return Map(p => p + d);
        }

        public MeshData Scale(float x, float y, float z)
        {
            var s = new Vector3(x, y, z);
            return Map(p => p * s);
        }

        public MeshData RotX(double a)
        {
            float c = (float)Math.Cos(a), s = (float)Math.Sin(a);
            return Map(p => new Vector3(p.X, p.Y * c - p.Z * s, p.Y * s + p.Z * c));
        }

        public MeshData RotY(double a)
        {
            float c = (float)Math.Cos(a), s = (float)Math.Sin(a);
            return Map(p => new Vector3(p.X * c + p.Z * s, p.Y, -p.X * s + p.Z * c));
        }

        public MeshData RotZ(double a)
        {
            float c = (float)Math.Cos(a), s = (float)Math.Sin(a);
            return Map(p => new Vector3(p.X * c - p.Y * s, p.X * s + p.Y * c, p.Z));
        }

        public Vector3[] Normals()
        {
            var n = new Vector3[Positions.Count];
            for (int i = 0; i < Indices.Count; i += 3)
            {
                int a = Indices[i], b = Indices[i + 1], c = Indices[i + 2];
                var face = Vector3.Cross(Positions[b] - Positions[a], Positions[c] - Positions[a]);
                n[a] += face;
                n[b] += face;
                n[c] += face;
            }
            foreach (var s in seams) n[s.a] = n[s.b] = n[s.a] + n[s.b];
            for (int i = 0; i < n.Length; i++)
            {
                float len = n[i].Length();
                n[i] = len > 1e-12f ? n[i] / len : Vector3.UnitY;
            }
            return n;
        }

        public double Area()
        {
            double sum = 0;
            for (int i = 0; i < Indices.Count; i += 3)
            {
                var a = Positions[Indices[i]];
                sum += Vector3.Cross(Positions[Indices[i + 1]] - a, Positions[Indices[i + 2]] - a).Length() * 0.5;
            }
            return sum;
        }

        /// <summary>Positive when faces point outward.</summary>
        public double SignedVolume()
        {
            double sum = 0;
            for (int i = 0; i < Indices.Count; i += 3)
                sum += Vector3.Dot(Positions[Indices[i]], Vector3.Cross(Positions[Indices[i + 1]], Positions[Indices[i + 2]])) / 6.0;
            return sum;
        }
    }
}
