using System.Collections.Generic;
using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>Glowing gold-and-blue clouds: layered billboards in one dynamic mesh, plus drifting shards.</summary>
    public sealed class LumenCloudSystem : MonoBehaviour
    {
        private const int Sprites = 15, Shards = 7, MaxClouds = 12;

        private readonly float[,] seeds = new float[Sprites, 6];
        private readonly Vector3[] positions = new Vector3[MaxClouds * Sprites * 4];
        private readonly Color[] colors = new Color[MaxClouds * Sprites * 4];
        private readonly List<Transform> shards = new List<Transform>();
        private Mesh mist;

        public void Initialise(SandriderAssets a)
        {
            var rng = new Rng(5150);
            for (int i = 0; i < Sprites; i++) for (int j = 0; j < 6; j++) seeds[i, j] = (float)rng.Next();

            var uvs = new Vector2[positions.Length];
            var indices = new int[MaxClouds * Sprites * 6];
            for (int q = 0; q < MaxClouds * Sprites; q++)
            {
                int k = q * 4, t = q * 6;
                uvs[k + 1] = Vector2.right;
                uvs[k + 2] = Vector2.one;
                uvs[k + 3] = Vector2.up;
                indices[t] = k; indices[t + 1] = k + 2; indices[t + 2] = k + 1;
                indices[t + 3] = k; indices[t + 4] = k + 3; indices[t + 5] = k + 2;
            }
            mist = new Mesh { name = "Lumen mist", hideFlags = HideFlags.DontSave };
            mist.MarkDynamic();
            mist.vertices = positions;
            mist.uv = uvs;
            mist.colors = colors;
            mist.triangles = indices;
            ModelSpace.Child(transform, "Mist", mist, a.mist, Vector3.zero, Quaternion.identity, false);

            var crystal = PbrMeshFactory.Get("Crystal", Shapes.Crystal);
            for (int i = 0; i < MaxClouds * Shards; i++)
                shards.Add(ModelSpace.Child(transform, "Shard", crystal, a.crystal, Vector3.zero, Quaternion.identity, false).transform);
        }

        private void OnDestroy()
        {
            Destroy(mist);
        }

        public void Sync(SandriderSim sim, float time, Transform view)
        {
            int cloud = 0;
            foreach (var c in sim.Clouds)
            {
                if (c.Taken || cloud == MaxClouds) continue;
                var centre = new Vector3((float)c.X, (float)c.Y + Mathf.Sin(time * 1.1f + c.Id) * 0.5f, 0);
                for (int i = 0; i < Sprites; i++) PlaceSprite((cloud * Sprites + i) * 4, i, centre, time, view);
                for (int i = 0; i < Shards; i++) PlaceShard(shards[cloud * Shards + i], i, centre, time);
                cloud++;
            }
            for (int k = cloud * Sprites * 4; k < positions.Length; k++) positions[k] = Vector3.zero;
            for (int i = cloud * Shards; i < shards.Count; i++) shards[i].localScale = Vector3.zero;
            mist.vertices = positions;
            mist.colors = colors;
            mist.bounds = new Bounds(new Vector3((float)sim.X, 0, 0), Vector3.one * 1000);
        }

        private void PlaceSprite(int k, int i, Vector3 centre, float time, Transform view)
        {
            float a = seeds[i, 0] * 6.283f + time * (0.25f + seeds[i, 1] * 0.4f) * (i % 2 == 1 ? 1 : -1);
            float r = 0.5f + seeds[i, 2] * 3.1f;
            float half = (3.2f + seeds[i, 3] * 4.6f) * 0.5f;
            float roll = seeds[i, 4] * 6.28f + time * (seeds[i, 5] - 0.5f) * 0.9f;
            var p = centre + new Vector3(Mathf.Cos(a) * r, Mathf.Sin(a) * r * 0.75f, Mathf.Sin(a * 1.3f + seeds[i, 1] * 6) * 2.2f);
            var x = (view.right * Mathf.Cos(roll) + view.up * Mathf.Sin(roll)) * half;
            var y = (view.up * Mathf.Cos(roll) - view.right * Mathf.Sin(roll)) * half;
            positions[k] = p - x - y;
            positions[k + 1] = p + x - y;
            positions[k + 2] = p + x + y;
            positions[k + 3] = p - x + y;
            float pulse = 0.7f + 0.3f * Mathf.Sin(time * 3 + i);
            var c = i % 3 == 0 ? new Color(0.2f * pulse, 0.55f * pulse, 2.4f * pulse, 0.8f) : new Color(1.7f * pulse, 0.95f * pulse, 0.3f * pulse, 0.8f);
            for (int j = 0; j < 4; j++) colors[k + j] = c;
        }

        private void PlaceShard(Transform t, int i, Vector3 centre, float time)
        {
            float a = seeds[i, 0] * 6.283f + time * (0.8f + seeds[i, 1]);
            float r = 0.7f + seeds[i, 2] * 2.1f;
            t.localPosition = centre + new Vector3(Mathf.Cos(a) * r, Mathf.Sin(a) * r * 0.8f, Mathf.Sin(a * 2) * 1.4f);
            t.localRotation = ModelSpace.Rotation(time * (seeds[i, 3] + 0.4f), time * seeds[i, 4] * 2, 0);
            t.localScale = Vector3.one * (0.16f + seeds[i, 3] * 0.24f);
        }
    }
}
