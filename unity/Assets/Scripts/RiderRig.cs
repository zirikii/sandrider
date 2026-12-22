using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>The rider: harness saddle, rein lines hooked to the horns, and a simulated cloak.</summary>
    public sealed class RiderRig : MonoBehaviour
    {
        private const int Across = 7, Down = 11;
        private const float Link = 0.27f, Width = 0.86f;

        private Transform body;
        private readonly Transform[] reins = new Transform[2];
        private readonly Transform[] hooks = new Transform[2];
        private readonly Vector3[] points = new Vector3[Across * Down];
        private readonly Vector3[] previous = new Vector3[Across * Down];
        private Mesh cloak;
        private float crouch;
        private bool started;

        public void Initialise(SandriderAssets a)
        {
            body = ModelSpace.Child(transform, "Body", Vector3.zero, Quaternion.identity).transform;
            ModelSpace.Child(body, "Suit", PbrMeshFactory.Get("RiderSuit", Shapes.RiderSuit), a.suit, Vector3.zero, Quaternion.identity);
            ModelSpace.Child(body, "Plate", PbrMeshFactory.Get("RiderPlate", Shapes.RiderPlate), a.plate, Vector3.zero, Quaternion.identity);
            ModelSpace.Child(body, "Visor", PbrMeshFactory.Get("RiderVisor", Shapes.RiderVisor), a.visor, Vector3.zero, Quaternion.identity, false);
            ModelSpace.Child(body, "Saddle", PbrMeshFactory.Get("RiderSaddle", Shapes.RiderSaddle), a.leather, Vector3.zero, Quaternion.identity);
            var rope = PbrMeshFactory.Get("Rope", () => Shapes.Cylinder(0.028f, 0.028f, 1, 5));
            for (int i = 0; i < 2; i++)
            {
                reins[i] = ModelSpace.Child(transform, "Rein", rope, a.leather, Vector3.zero, Quaternion.identity).transform;
                hooks[i] = ModelSpace.Child(transform, "Hook", PbrMeshFactory.Get("Hook", Shapes.Hook), a.plate, Vector3.zero, Quaternion.identity).transform;
            }

            cloak = new Mesh { name = "Cloak", hideFlags = HideFlags.DontSave };
            cloak.MarkDynamic();
            var uvs = new Vector2[points.Length];
            var indices = new int[(Across - 1) * (Down - 1) * 6];
            int t = 0;
            for (int r = 0; r < Down; r++)
            {
                for (int i = 0; i < Across; i++)
                {
                    int k = r * Across + i;
                    uvs[k] = new Vector2(i / (Across - 1f), r / (Down - 1f));
                    if (r == Down - 1 || i == Across - 1) continue;
                    indices[t++] = k; indices[t++] = k + 1; indices[t++] = k + Across;
                    indices[t++] = k + 1; indices[t++] = k + Across + 1; indices[t++] = k + Across;
                }
            }
            cloak.vertices = points;
            cloak.uv = uvs;
            cloak.triangles = indices;
            var go = ModelSpace.Child(transform, "Cloak", cloak, a.cloak, Vector3.zero, Quaternion.identity);
            go.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
        }

        private void OnDestroy()
        {
            Destroy(cloak);
        }

        public void Pose(Transform segment, float radius, Transform head, SandriderSim sim, float time, float dt)
        {
            float want = !sim.Airborne || sim.Hold ? 1 : 0;
            crouch += (want - crouch) * Mathf.Min(1, dt * 9);
            var rot = segment.rotation * ModelSpace.Rotation(0, 0, -0.1f - crouch * 0.38f + 0.03f * Mathf.Sin(time * 7));
            body.SetPositionAndRotation(segment.position + segment.rotation * new Vector3(0, radius * 1.17f, 0), rot);
            body.localScale = new Vector3(1.12f, 1.12f * (1 - crouch * 0.2f), 1.12f);

            SimulateCloak(sim, time, dt);

            for (int i = 0; i < 2; i++)
            {
                float z = i == 0 ? 0.3f : -0.3f;
                var a = body.TransformPoint(ModelSpace.Point(0.92, 1.3, z));
                var b = head.TransformPoint(ModelSpace.Point(-1.5, 1.75, z * 3.2));
                reins[i].SetPositionAndRotation((a + b) * 0.5f, Quaternion.FromToRotation(Vector3.up, b - a));
                reins[i].localScale = new Vector3(1, Vector3.Distance(a, b), 1);
                hooks[i].SetPositionAndRotation(head.TransformPoint(ModelSpace.Point(-1.5, 1.6, z * 3.2)), head.rotation);
            }
        }

        private Vector3 Anchor(int i)
        {
            float u = i / (Across - 1f) - 0.5f;
            return body.TransformPoint(ModelSpace.Point(0.02 - 0.12 * Mathf.Cos(u * 3), 1.72, u * Width));
        }

        private void SimulateCloak(SandriderSim sim, float time, float dt)
        {
            if (!started || Vector3.Distance(points[0], Anchor(0)) > 12)
            {
                for (int k = 0; k < points.Length; k++)
                    previous[k] = points[k] = Anchor(k % Across) + new Vector3(-(k / Across) * Link, -(k / Across) * 0.04f, 0);
                started = true;
            }
            int steps = Mathf.Clamp(Mathf.RoundToInt(dt * 120), 1, 4);
            float h = dt / steps;
            // The cloth lives in world space, so it is carried most of the way with the rider and wind does the rest.
            var carry = new Vector3((float)sim.Vx, (float)sim.Vy, 0) * ((float)sim.TimeScale * h * 0.93f);
            float drag = sim.Airborne ? 1 : 0.55f;
            for (int n = 0; n < steps; n++)
            {
                for (int k = Across; k < points.Length; k++)
                {
                    int row = k / Across;
                    float flutter = Mathf.Sin(time * 15 - row * 0.9f + k) * 26 + Mathf.Sin(time * 8.3f - row * 0.5f) * 22;
                    var velocity = (points[k] - previous[k]) * 0.9f;
                    previous[k] = points[k] + carry;
                    points[k] += carry + velocity + new Vector3(-62 * drag, -9 + flutter * 0.55f, flutter * 0.42f) * (h * h * 6);
                }
                for (int i = 0; i < Across; i++) points[i] = Anchor(i);
                for (int it = 0; it < 5; it++)
                {
                    for (int k = 0; k < points.Length; k++)
                    {
                        int row = k / Across;
                        if (k % Across < Across - 1) Constrain(k, k + 1, Width / (Across - 1) * (1 + row * 0.075f) * 1.12f);
                        if (row < Down - 1) Constrain(k, k + Across, Link);
                    }
                }
            }
            cloak.vertices = points;
            cloak.RecalculateNormals();
            cloak.RecalculateTangents();
            cloak.RecalculateBounds();
        }

        private void Constrain(int a, int b, float rest)
        {
            var d = points[b] - points[a];
            float len = Mathf.Max(d.magnitude, 1e-6f);
            d *= (len - rest) / len;
            bool fixedA = a < Across, fixedB = b < Across;
            if (!fixedA) points[a] += d * (fixedB ? 1 : 0.5f);
            if (!fixedB) points[b] -= d * (fixedA ? 1 : 0.5f);
        }
    }
}
