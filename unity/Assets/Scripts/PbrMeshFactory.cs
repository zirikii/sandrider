using System;
using System.Collections.Generic;
using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>Turns engine-free shape data into Unity meshes. Fixed shapes are built once and cached.</summary>
    public static class PbrMeshFactory
    {
        private static readonly Dictionary<string, Mesh> Cache = new Dictionary<string, Mesh>();

        public static Mesh Get(string key, Func<MeshData> build)
        {
            if (Cache.TryGetValue(key, out var mesh) && mesh != null) return mesh;
            mesh = ToMesh(build(), key);
            Cache[key] = mesh;
            return mesh;
        }

        public static Mesh ToMesh(MeshData data, string name)
        {
            int n = data.Positions.Count;
            var source = data.Normals();
            var positions = new Vector3[n];
            var normals = new Vector3[n];
            var uvs = new Vector2[n];
            var colors = new Color[n];
            for (int i = 0; i < n; i++)
            {
                var p = data.Positions[i];
                positions[i] = new Vector3(p.X, p.Y, -p.Z);
                normals[i] = new Vector3(source[i].X, source[i].Y, -source[i].Z);
                uvs[i] = new Vector2(data.Uvs[i].X, data.Uvs[i].Y);
                colors[i] = new Color(data.Glow[i], 0, 0, 1);
            }
            // Mirroring z keeps the on-screen winding counter-clockwise; Unity wants clockwise.
            var indices = data.Indices.ToArray();
            for (int i = 0; i < indices.Length; i += 3) (indices[i + 1], indices[i + 2]) = (indices[i + 2], indices[i + 1]);

            var mesh = new Mesh { name = name, hideFlags = HideFlags.DontSave };
            if (n > 65535) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.vertices = positions;
            mesh.normals = normals;
            mesh.uv = uvs;
            mesh.colors = colors;
            mesh.triangles = indices;
            mesh.RecalculateTangents();
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>Unit disc facing +x, for the throat.</summary>
        public static Mesh Disc()
        {
            return Get("Disc", () =>
            {
                var m = new MeshData();
                int c = m.Vertex(System.Numerics.Vector3.Zero, 0.5f, 0.5f);
                for (int i = 0; i <= 36; i++)
                {
                    double a = i / 36.0 * Math.PI * 2;
                    float y = (float)Math.Cos(a), z = (float)Math.Sin(a);
                    m.Vertex(new System.Numerics.Vector3(0, y, z), y * 0.5f + 0.5f, z * 0.5f + 0.5f);
                    if (i > 0) m.Triangle(c, c + i, c + i + 1);
                }
                return m;
            });
        }
    }
}
