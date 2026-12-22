using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>Poses the articulated skarn along the simulated head path and drives its jaws, fins and light.</summary>
    public sealed class WormController : MonoBehaviour
    {
        private const int RiderSegment = 4;
        private const double HeadOffset = 1.5;
        private static readonly int GlowId = Shader.PropertyToID("_SandGlow");
        private static readonly int BulgeId = Shader.PropertyToID("_SandBulge");

        private int count;
        private float spacing;
        private Transform[] rings, spines, fins;
        private Transform head, tail;
        private readonly Transform[] jaws = new Transform[5];
        private Light headLight;
        private RiderRig rider;
        private double[] distances, samples;
        private readonly Vector4[] glow = new Vector4[6];
        private readonly Vector4[] bulge = new Vector4[6];
        private float jawOpen = 0.15f;

        public float GlowEnergy { get; private set; } = 1;
        public Vector3 HeadPosition => head.position;

        public void Initialise(SandriderAssets a, Tuning t)
        {
            count = t.segmentCount;
            spacing = (float)t.segmentSpacing;
            rings = Parts("Ring", PbrMeshFactory.Get("Ring", Shapes.Ring), a.armour);
            spines = Parts("Spine", PbrMeshFactory.Get("Spine", () => Shapes.Blade(1.25, 1.35, 0.95, 0.13)), a.horn);
            fins = Parts("Fin", PbrMeshFactory.Get("Fin", () => Shapes.Blade(1.5, 1.05, 0.9, 0.09)), a.horn);
            BuildHead(a);
            tail = ModelSpace.Child(transform, "Tail", Vector3.zero, Quaternion.identity).transform;
            var fluke = PbrMeshFactory.Get("Fluke", () => Shapes.Blade(2.4, 1.5, 1.9, 0.09));
            foreach (float r in new[] { 0.35f, Mathf.PI / 2 + 0.25f, -Mathf.PI / 2 - 0.25f })
                ModelSpace.Child(tail, "Fluke", fluke, a.horn, Vector3.zero, ModelSpace.Rotation(r, 0, 0));

            headLight = ModelSpace.Child(transform, "Head light", Vector3.zero, Quaternion.identity).AddComponent<Light>();
            headLight.type = LightType.Point;
            headLight.color = new Color(0.35f, 0.93f, 0.89f);
            headLight.range = 26;
            headLight.shadows = LightShadows.None;

            rider = ModelSpace.Child(transform, "Rider", Vector3.zero, Quaternion.identity).AddComponent<RiderRig>();
            rider.Initialise(a);

            distances = new double[count + 3];
            for (int i = 1; i < distances.Length; i++) distances[i] = HeadOffset + (i - 1) * t.segmentSpacing;
            samples = new double[distances.Length * 2];
        }

        private Transform[] Parts(string label, Mesh mesh, Material material)
        {
            var set = new Transform[count];
            for (int i = 0; i < count; i++) set[i] = ModelSpace.Child(transform, label, mesh, material, Vector3.zero, Quaternion.identity).transform;
            return set;
        }

        private void BuildHead(SandriderAssets a)
        {
            head = ModelSpace.Child(transform, "Head", Vector3.zero, Quaternion.identity).transform;
            head.localScale = Vector3.one * 1.22f;
            ModelSpace.Child(head, "Skull", PbrMeshFactory.Get("Skull", Shapes.Skull), a.skull, Vector3.zero, Quaternion.identity);
            for (int i = 0; i < 5; i++)
            {
                var spoke = ModelSpace.Child(head, "Jaw", Vector3.zero, ModelSpace.Rotation(i / 5.0 * Mathf.PI * 2, 0, 0)).transform;
                jaws[i] = ModelSpace.Child(spoke, "Hinge", new Vector3(0.42f, 1.02f, 0), Quaternion.identity).transform;
                ModelSpace.Child(jaws[i], "Shell", PbrMeshFactory.Get("Jaw", Shapes.Jaw), a.skull, Vector3.zero, Quaternion.identity);
                ModelSpace.Child(jaws[i], "Teeth", PbrMeshFactory.Get("JawTeeth", Shapes.JawTeeth), a.tooth, Vector3.zero, Quaternion.identity);
            }
            ModelSpace.Child(head, "Throat", PbrMeshFactory.Disc(), a.throat, new Vector3(-0.75f, 0, 0), Quaternion.identity, false);
            ModelSpace.Child(head, "Fangs", PbrMeshFactory.Get("ThroatTeeth", Shapes.ThroatTeeth), a.tooth, new Vector3(0.35f, 0, 0), Quaternion.identity);

            var big = PbrMeshFactory.Get("HornLarge", () => Shapes.Horn(3.7, 0.3));
            var small = PbrMeshFactory.Get("HornSmall", () => Shapes.Horn(2.1, 0.19));
            var eye = PbrMeshFactory.Get("Eye", () => Shapes.Sphere(1, 12, 8));
            foreach (int side in new[] { -1, 1 })
            {
                ModelSpace.Child(head, "Horn", big, a.horn, ModelSpace.Point(-0.55, 1.0, side * 0.72), ModelSpace.Rotation(side * 0.42, side * 0.22, 0.05));
                ModelSpace.Child(head, "Horn", small, a.horn, ModelSpace.Point(-0.7, 0.15, side * 1.35), ModelSpace.Rotation(side * 1.25, side * 0.32, 0));
                for (int i = 0; i < 3; i++)
                {
                    float ang = 0.82f + i * 0.27f, r = 1.3f - i * 0.015f;
                    var e = ModelSpace.Child(head, "Eye", eye, a.eye, ModelSpace.Point(-0.05 - i * 0.36, Mathf.Cos(ang) * r, Mathf.Sin(ang) * r * side), Quaternion.identity, false);
                    e.transform.localScale = Vector3.one * (0.105f - i * 0.018f);
                }
            }
        }

        private static float Sway(float time, int i)
        {
            return Mathf.Sin(time * 2.6f - i * 0.34f) * 0.03f * Mathf.Min(i, 14);
        }

        public void Pose(SandriderSim sim, float time, float dt)
        {
            sim.SampleBody(distances, samples);
            for (int i = 0; i < count; i++)
            {
                int k = (i + 1) * 2;
                var p = new Vector3((float)samples[k], (float)samples[k + 1], -Sway(time, i));
                var ahead = new Vector3((float)samples[k - 2], (float)samples[k - 1], -Sway(time, i));
                var behind = new Vector3((float)samples[k + 2], (float)samples[k + 3], -Sway(time, i + 1));
                var rot = ModelSpace.Facing((ahead - behind).normalized);
                float s = i / (count - 1f);
                float r = (float)Shapes.BodyRadius(s);
                rings[i].SetPositionAndRotation(p, rot);
                rings[i].localScale = new Vector3(spacing * 1.12f, r, r);

                bool saddle = i >= RiderSegment - 1 && i <= RiderSegment + 1;
                float sp = saddle ? 0.001f : (0.35f + 0.75f * Mathf.Sin(Mathf.Min(1, s * 1.35f + 0.12f) * Mathf.PI)) * (r / 1.5f + 0.25f);
                spines[i].SetPositionAndRotation(p + rot * new Vector3(0, r * 1.05f, 0), rot);
                spines[i].localScale = Vector3.one * sp;

                int side = i % 2 == 0 ? 1 : -1;
                float stroke = Mathf.Sin(time * 9 - i * 0.7f) * 0.32f;
                fins[i].SetPositionAndRotation(
                    p + rot * ModelSpace.Point(0, Mathf.Cos(1.75f) * r, side * r * 0.98f),
                    rot * ModelSpace.Rotation(side * (1.75 + stroke * 0.5), 0, 0));
                fins[i].localScale = Vector3.one * (i > 5 ? r / 1.5f * 0.85f : 0.001f);
            }

            float target = sim.Crashed ? 0.75f : sim.Airborne ? 0.95f : sim.Hold ? 0.03f : 0.14f;
            jawOpen += (target - jawOpen) * Mathf.Min(1, dt * (sim.Airborne ? 7 : 12));
            for (int i = 0; i < 5; i++) jaws[i].localRotation = ModelSpace.Rotation(0, 0, jawOpen * (0.92f + 0.08f * Mathf.Sin(time * 6 + i * 2)));

            var velocity = new Vector3((float)sim.Vx, (float)sim.Vy, 0).normalized;
            var neck = new Vector3((float)(samples[0] - samples[4]), (float)(samples[1] - samples[5]), 0).normalized;
            var facing = Vector3.Lerp(neck, velocity, 0.35f).normalized;
            var headPos = new Vector3((float)sim.X, (float)sim.Y, 0);
            head.SetPositionAndRotation(headPos - facing * 0.35f, ModelSpace.Facing(facing));
            tail.SetPositionAndRotation(rings[count - 1].position, rings[count - 1].rotation);

            float energy = 0.75f + (float)sim.Pressure * 1.5f + (sim.BoostTimer > 0 ? 1.6f : 0) + sim.Combo * 0.06f;
            GlowEnergy += (energy - GlowEnergy) * Mathf.Min(1, dt * 8);
            headLight.transform.position = headPos + facing * 1.5f + new Vector3(0, 0, -1.8f);
            headLight.intensity = 5 + GlowEnergy * 9;

            float buried = Mathf.Clamp01((float)sim.Depth / 2);
            for (int i = 0; i < 6; i++)
            {
                Vector3 g = rings[Mathf.Min(count - 1, i * 6)].position;
                glow[i] = new Vector4(g.x, g.y, 0, (0.35f + GlowEnergy * 0.4f) * (i == 0 ? 0.6f + buried * 0.8f : 0.75f - i * 0.08f));
                Vector3 b = rings[Mathf.Min(count - 1, i * 4)].position;
                float depth = (float)sim.Dunes.Height(b.x) - b.y;
                bulge[i] = new Vector4(b.x, Mathf.Max(0, 1 - Mathf.Abs(depth - 1.8f) / 4.2f) * 1.15f * (1 - i * 0.09f), 3.4f, 0);
            }
            Shader.SetGlobalVectorArray(GlowId, glow);
            Shader.SetGlobalVectorArray(BulgeId, bulge);

            rider.Pose(rings[RiderSegment], (float)Shapes.BodyRadius(RiderSegment / (count - 1.0)), head, sim, time, dt);
        }
    }
}
