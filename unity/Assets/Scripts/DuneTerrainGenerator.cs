using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>
    /// Streams the dunes: surface, cutaway wall and front veil near the track,
    /// plus tall ranges out to the haze. Vertices are computed on worker threads.
    /// </summary>
    public sealed class DuneTerrainGenerator : MonoBehaviour
    {
        public const float TrenchFront = 3.2f;
        public const float TrenchBack = -3.4f;
        private const float ChunkSize = 48, NearDepth = 240, FarChunk = 320, FarDepth = 1300, WallBottom = -70, Tile = 11;
        private const int Cols = 72, Rows = 58, FarCols = 56, FarRows = 26;

        /// <summary>Toward the key light in model axes; matches the directional light in the scene.</summary>
        private static readonly double[] Key = { 0.666, 0.558, -0.494 };

        private sealed class Grid
        {
            public Vector3[] Positions, Normals;
            public Vector2[] Uvs, Depths;
            public Color[] Colors;
            public int[] Indices;
        }

        private sealed class Chunk
        {
            public Task<Grid[]> Work;
            public GameObject Root;
        }

        private SandriderAssets assets;
        private DuneField dunes;
        private readonly Dictionary<int, Chunk> near = new Dictionary<int, Chunk>();
        private readonly Dictionary<int, Chunk> far = new Dictionary<int, Chunk>();
        private readonly List<int> stale = new List<int>();

        public void Initialise(SandriderAssets a)
        {
            assets = a;
        }

        public void SetDunes(DuneField field, float x)
        {
            Clear(near);
            Clear(far);
            dunes = field;
            Stream(x, true);
        }

        /// <summary>wait: finish every visible chunk now (run start). Otherwise results arrive as they complete.</summary>
        public void Stream(float x, bool wait = false)
        {
            Sync(near, ChunkSize, x - 130, x + 330, wait, BuildNear, new[] { assets.sand, assets.cutaway, assets.veil });
            Sync(far, FarChunk, x - 900, x + 2100, wait, BuildFar, new[] { assets.farSand });
        }

        private void Sync(Dictionary<int, Chunk> map, float size, float from, float to, bool wait, Func<DuneField, int, Grid[]> build, Material[] materials)
        {
            int a = Mathf.FloorToInt(from / size), b = Mathf.FloorToInt(to / size);
            stale.Clear();
            foreach (int i in map.Keys) if (i < a - 1 || i > b + 1) stale.Add(i);
            foreach (int i in stale)
            {
                Release(map[i]);
                map.Remove(i);
            }
            var field = dunes;
            for (int i = a; i <= b; i++)
            {
                if (map.ContainsKey(i)) continue;
                int index = i;
                map[i] = new Chunk { Work = Task.Run(() => build(field, index)) };
            }
            foreach (var c in map.Values)
            {
                if (c.Root != null || !(wait || c.Work.IsCompleted)) continue;
                Upload(c, materials);
                if (!wait) break;
            }
        }

        private void Upload(Chunk c, Material[] materials)
        {
            var grids = c.Work.Result;
            c.Root = new GameObject("Dunes") { hideFlags = HideFlags.DontSave };
            c.Root.transform.SetParent(transform, false);
            for (int i = 0; i < grids.Length; i++)
            {
                var g = grids[i];
                var mesh = new Mesh { name = materials[i].name, hideFlags = HideFlags.DontSave };
                mesh.vertices = g.Positions;
                if (g.Normals != null) mesh.normals = g.Normals;
                mesh.uv = g.Uvs;
                if (g.Depths != null) mesh.uv2 = g.Depths;
                if (g.Colors != null) mesh.colors = g.Colors;
                mesh.triangles = g.Indices;
                mesh.RecalculateBounds();
                var go = ModelSpace.Child(c.Root.transform, mesh.name, mesh, materials[i], Vector3.zero, Quaternion.identity, false);
                go.GetComponent<MeshRenderer>().receiveShadows = true;
            }
        }

        private static void Release(Chunk c)
        {
            if (c.Root == null) return;
            foreach (var f in c.Root.GetComponentsInChildren<MeshFilter>()) Destroy(f.sharedMesh);
            Destroy(c.Root);
        }

        private static void Clear(Dictionary<int, Chunk> map)
        {
            foreach (var c in map.Values) Release(c);
            map.Clear();
        }

        private void OnDestroy()
        {
            Clear(near);
            Clear(far);
        }

        private static Grid[] BuildNear(DuneField d, int index)
        {
            float x0 = index * ChunkSize;
            double ZAt(double v) => TrenchFront - v * 14 - (NearDepth - 14 + TrenchFront) * Math.Pow(v, 2.6);
            return new[]
            {
                Heights(x0, ChunkSize, Cols, Rows, ZAt, d.Height3, 2.2),
                Curtain(d, x0, TrenchBack),
                Curtain(d, x0, TrenchFront),
            };
        }

        private static Grid[] BuildFar(DuneField d, int index)
        {
            double ZAt(double v) => -NearDepth + 14 - (FarDepth - NearDepth) * Math.Pow(v, 1.5);
            // Tuck the seam just under the near terrain.
            double H(double x, double z) => d.FarHeight(x, z) - 1.2 * DuneField.Smooth01((z + NearDepth + 4) / 14);
            return new[] { Heights(index * FarChunk, FarChunk, FarCols, FarRows, ZAt, H, 16) };
        }

        private static Grid Heights(float x0, float width, int cols, int rows, Func<double, double> zAt, Func<double, double, double> h, double shadeStep)
        {
            int n = (cols + 1) * (rows + 1);
            var g = new Grid { Positions = new Vector3[n], Normals = new Vector3[n], Uvs = new Vector2[n], Colors = new Color[n], Indices = new int[cols * rows * 6] };
            int k = 0;
            for (int r = 0; r <= rows; r++)
            {
                double z = zAt((double)r / rows);
                double e = 0.3 + Math.Abs(z) * 0.006;
                for (int c = 0; c <= cols; c++, k++)
                {
                    double x = x0 + (double)c / cols * width;
                    double y = h(x, z);
                    g.Positions[k] = ModelSpace.Point(x, y, z);
                    g.Normals[k] = ModelSpace.Point((h(x - e, z) - h(x + e, z)) / (2 * e), 1, (h(x, z - e) - h(x, z + e)) / (2 * e)).normalized;
                    g.Uvs[k] = new Vector2((float)(x / Tile), (float)(-z / Tile));
                    double open = 1;
                    for (int s = 1; s <= 7; s++)
                    {
                        double dist = shadeStep * s * (0.6 + s * 0.35);
                        double gap = y + 0.15 + Key[1] * 0.62 * dist - h(x + Key[0] * dist, z + Key[2] * dist);
                        open = Math.Min(open, 0.5 + gap / (0.12 * dist + 0.25));
                    }
                    g.Colors[k] = new Color((float)Math.Max(0, open), 0, 0, 1);
                }
            }
            int t = 0, w = cols + 1;
            for (int r = 0; r < rows; r++)
            {
                for (int c = 0; c < cols; c++)
                {
                    int a = r * w + c;
                    g.Indices[t++] = a; g.Indices[t++] = a + w; g.Indices[t++] = a + 1;
                    g.Indices[t++] = a + 1; g.Indices[t++] = a + w; g.Indices[t++] = a + w + 1;
                }
            }
            return g;
        }

        private static Grid Curtain(DuneField d, float x0, float z)
        {
            const float tile = 15;
            int n = (Cols + 1) * 2;
            var g = new Grid { Positions = new Vector3[n], Uvs = new Vector2[n], Depths = new Vector2[n], Indices = new int[Cols * 6] };
            for (int c = 0; c <= Cols; c++)
            {
                double x = x0 + (double)c / Cols * ChunkSize;
                double y = d.Height3(x, z);
                double yb = Math.Min(y - 40, WallBottom);
                g.Positions[c * 2] = ModelSpace.Point(x, y, z);
                g.Positions[c * 2 + 1] = ModelSpace.Point(x, yb, z);
                g.Uvs[c * 2] = new Vector2((float)(x / tile), (float)(y / tile));
                g.Uvs[c * 2 + 1] = new Vector2((float)(x / tile), (float)(yb / tile));
                g.Depths[c * 2 + 1] = new Vector2((float)(y - yb), 0);
                if (c == Cols) break;
                int t = c * 6, a = c * 2;
                g.Indices[t] = a; g.Indices[t + 1] = a + 2; g.Indices[t + 2] = a + 1;
                g.Indices[t + 3] = a + 1; g.Indices[t + 4] = a + 2; g.Indices[t + 5] = a + 3;
            }
            return g;
        }
    }
}
