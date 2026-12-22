using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>All loose sand, sparks and glow, emitted from code into four shared particle systems.</summary>
    public sealed class SandEffects : MonoBehaviour
    {
        private static readonly Color Sand = new Color(0.46f, 0.235f, 0.105f);
        private static readonly Color Gold = new Color(1, 0.62f, 0.22f);
        private static readonly Color Teal = new Color(0.4f, 0.9f, 1);

        private ParticleSystem dust, grains, sparks, glow;
        private Rng rng = new Rng(90210);
        private float wake, shed, dig, drift, smoke;

        public void Initialise(SandriderAssets a)
        {
            dust = Create("Dust", a.dust, 1400, 3.2f, 1.5f, 0.3f, 0, true);
            var noise = dust.noise;
            noise.enabled = true;
            noise.strength = 1.6f;
            noise.frequency = 0.22f;
            noise.scrollSpeed = 0.5f;
            grains = Create("Grains", a.grains, 4500, 26, 0.35f, 1, 0.045f, false);
            sparks = Create("Sparks", a.sparks, 700, 22, 0.6f, 1, 0.06f, false);
            glow = Create("Glow", a.mist, 500, -1.5f, 1.8f, 0.45f, 0, false);
        }

        private ParticleSystem Create(string label, Material material, int max, float gravity, float drag, float startScale, float stretch, bool atlas)
        {
            var go = ModelSpace.Child(transform, label, Vector3.zero, Quaternion.identity);
            var ps = go.AddComponent<ParticleSystem>();
            ps.Stop(true, ParticleSystemStopBehavior.StopEmittingAndClear);
            var main = ps.main;
            main.loop = true;
            main.playOnAwake = false;
            main.maxParticles = max;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.gravityModifier = gravity / 9.81f;
            var emission = ps.emission;
            emission.enabled = false;
            var shape = ps.shape;
            shape.enabled = false;

            var limit = ps.limitVelocityOverLifetime;
            limit.enabled = true;
            limit.limit = 1000;
            limit.dampen = 0;
            limit.drag = drag;
            limit.multiplyDragByParticleSize = false;
            limit.multiplyDragByParticleVelocity = false;

            if (startScale < 1)
            {
                var size = ps.sizeOverLifetime;
                size.enabled = true;
                size.size = new ParticleSystem.MinMaxCurve(1, new AnimationCurve(new Keyframe(0, startScale, 0, 2), new Keyframe(1, 1, 0.2f, 0)));
            }
            var fade = new Gradient();
            fade.SetKeys(
                new[] { new GradientColorKey(Color.white, 0), new GradientColorKey(Color.white, 1) },
                new[] { new GradientAlphaKey(0, 0), new GradientAlphaKey(1, 0.1f), new GradientAlphaKey(0.45f, 0.55f), new GradientAlphaKey(0, 1) });
            var color = ps.colorOverLifetime;
            color.enabled = true;
            color.color = fade;
            if (atlas)
            {
                var sheet = ps.textureSheetAnimation;
                sheet.enabled = true;
                sheet.numTilesX = sheet.numTilesY = 2;
                sheet.animation = ParticleSystemAnimationType.WholeSheet;
                sheet.frameOverTime = new ParticleSystem.MinMaxCurve(0);
                sheet.startFrame = new ParticleSystem.MinMaxCurve(0, 0.999f);
            }

            var r = go.GetComponent<ParticleSystemRenderer>();
            r.sharedMaterial = material;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            r.receiveShadows = false;
            r.maxParticleSize = 3;
            if (stretch > 0)
            {
                r.renderMode = ParticleSystemRenderMode.Stretch;
                r.velocityScale = stretch;
                r.lengthScale = 1;
            }
            ps.Play();
            return ps;
        }

        public void Clear()
        {
            foreach (var ps in new[] { dust, grains, sparks, glow }) ps.Clear();
        }

        public void SetTimeScale(float scale)
        {
            foreach (var ps in new[] { dust, grains, sparks, glow })
            {
                var main = ps.main;
                main.simulationSpeed = scale;
            }
        }

        private float R(float a, float b) => rng.Range(a, b);

        private void Emit(ParticleSystem ps, Vector3 p, Vector3 v, float life, float size, Color color, float alpha)
        {
            // Particle systems convert vertex colours to linear on upload; ours start out linear.
            color = color.gamma;
            color.a = alpha;
            var e = new ParticleSystem.EmitParams
            {
                position = p, velocity = v, startLifetime = life, startSize = size, startColor = color,
                rotation = ps == dust || ps == glow ? R(0, 360) : 0, angularVelocity = ps == dust || ps == glow ? R(-40, 40) : 0,
            };
            ps.Emit(e, 1);
        }

        private void Puff(Vector3 p, Vector3 v, float life, float size, float grow, float alpha, float tone = 1)
        {
            Emit(dust, p, v, life, (size + grow * 0.7f * Mathf.Min(life, 1.4f)) * 2, Sand * (tone * R(0.85f, 1.12f)), alpha);
        }

        private void Grain(Vector3 p, Vector3 v, float life)
        {
            Emit(grains, p, v, life, R(0.09f, 0.28f), new Color(0.62f, 0.33f, 0.15f) * R(0.5f, 1.3f), 0.9f);
        }

        private void Spark(Vector3 p, Vector3 v, float life, float size, Color c)
        {
            Emit(sparks, p, v, life, size * 2, c, 1);
        }

        public void Breach(float x, float y, float slope, float speed, float vx)
        {
            float p = Mathf.Min(1.6f, speed / 24);
            for (int i = 0; i < 135 * p; i++)
            {
                float a = R(0, Mathf.PI * 2), o = Mathf.Sqrt(R(0, 1)), up = speed * R(0.18f, 0.95f) * (1.1f - o * 0.55f);
                float cx = Mathf.Cos(a) * o, cz = Mathf.Sin(a) * o;
                Puff(new Vector3(x + cx * 2.6f, y + R(-0.8f, 1.2f), cz * 2.6f),
                    new Vector3(vx * R(0.12f, 0.5f) + cx * 11 * p - slope * 0.5f * up, up, cz * 9 * p),
                    R(1.1f, 2.9f), R(1, 2.5f), R(3.2f, 7.5f), R(0.5f, 0.95f));
            }
            for (int i = 0; i < 900 * p; i++)
            {
                float a = R(0, Mathf.PI * 2), o = Mathf.Sqrt(R(0, 1));
                Grain(new Vector3(x + Mathf.Cos(a) * 2, y + R(0, 1), Mathf.Sin(a) * 2),
                    new Vector3(vx * R(0.15f, 0.85f) + Mathf.Cos(a) * o * 14, speed * R(0.25f, 1.25f), Mathf.Sin(a) * o * 12), R(1, 2.6f));
            }
        }

        public void Dive(float x, float y, float speed, float vx, bool clean)
        {
            float p = Mathf.Min(1.4f, speed / 40);
            for (int i = 0; i < 70 * p; i++)
                Puff(new Vector3(x + R(-2, 1), y + R(-0.4f, 0.8f), R(-2.8f, 2.6f)), new Vector3(vx * R(-0.1f, 0.3f), R(3, 15) * p, R(-7, 6)), R(0.8f, 1.8f), R(0.6f, 1.4f), R(2, 4.6f), R(0.4f, 0.75f));
            for (int i = 0; i < 330 * p; i++)
                Grain(new Vector3(x + R(-2, 1), y + 0.4f, R(-2.4f, 2)), new Vector3(vx * R(-0.2f, 0.7f), R(5, 25) * p, R(-10, 10)), R(0.7f, 1.9f));
            if (!clean) return;
            for (int i = 0; i < 60; i++)
                Spark(new Vector3(x, y + 0.5f, R(-2.2f, 1.5f)), new Vector3(vx * R(-0.1f, 0.9f), R(4, 20), R(-8, 8)), R(0.4f, 1), R(0.05f, 0.11f), Gold);
        }

        public void Impact(float x, float y, float vx, float vy)
        {
            var p = new Vector3(x, y, 0);
            for (int i = 0; i < 210; i++)
            {
                float a = R(0, Mathf.PI * 2), s = R(6, 38);
                Spark(p, new Vector3(Mathf.Cos(a) * s - vx * 0.2f, Mathf.Sin(a) * s * 0.8f + 6, R(-16, 14)), R(0.25f, 0.9f), R(0.06f, 0.17f), Color.Lerp(new Color(1, 0.36f, 0.08f), Gold, R(0, 1)));
            }
            for (int i = 0; i < 55; i++)
            {
                float a = R(0, Mathf.PI * 2);
                Puff(p, new Vector3(Mathf.Cos(a) * R(3, 17), Mathf.Sin(a) * R(3, 14) + 5 - vy * 0.1f, R(-9, 5)), R(0.8f, 1.7f), 1.2f, 6, 0.8f, 0.62f);
            }
        }

        public void NearMiss(float x, float y, float side)
        {
            for (int i = 0; i < 85; i++)
                Spark(new Vector3(x + R(-1.5f, 0.5f), y + side * 1.4f, R(-2, 1)), new Vector3(R(-24, 12), side * R(1, 15), R(-11, 9)), R(0.25f, 0.7f), R(0.05f, 0.12f), Teal);
        }

        public void LumenBurst(float x, float y, float vx)
        {
            var p = new Vector3(x, y, 0);
            for (int i = 0; i < 46; i++)
            {
                float a = R(0, Mathf.PI * 2), s = R(3, 17);
                Emit(glow, p, new Vector3(Mathf.Cos(a) * s + vx * 0.6f, Mathf.Sin(a) * s, R(-6, 6)), R(0.5f, 1.2f), R(3, 7), i % 2 == 0 ? new Color(0.3f, 0.5f, 1) : Gold, 0.5f);
            }
            for (int i = 0; i < 130; i++)
            {
                float a = R(0, Mathf.PI * 2), s = R(4, 26);
                Spark(p, new Vector3(Mathf.Cos(a) * s + vx * 0.7f, Mathf.Sin(a) * s, R(-9, 9)), R(0.4f, 1.2f), R(0.05f, 0.12f), i % 3 == 0 ? new Color(0.2f, 0.5f, 1) : Gold);
            }
        }

        private static bool Tick(ref float carry)
        {
            if (carry < 1) return false;
            carry--;
            return true;
        }

        /// <summary>Continuous effects tied to the body, the machines and the wind.</summary>
        public void Ambient(SandriderSim sim, float dt)
        {
            float x = (float)sim.X, y = (float)sim.Y, vx = (float)sim.Vx, vy = (float)sim.Vy, depth = (float)sim.Depth;
            var dunes = sim.Dunes;

            if (depth > -1.6f && depth < 4.5f) wake += dt * 70;
            while (Tick(ref wake))
            {
                float bx = x - R(0, 9), by = (float)dunes.Height(bx);
                if (R(0, 1) < 0.45f) Puff(new Vector3(bx, by + 0.7f, R(-3, 2.5f)), new Vector3(vx * R(-0.05f, 0.3f), R(1.5f, 8), R(-7, 6)), R(0.6f, 1.5f), 0.6f, R(1.6f, 3.6f), R(0.3f, 0.6f));
                for (int i = 0; i < 3; i++) Grain(new Vector3(bx, by + 0.8f, R(-3, 2)), new Vector3(vx * R(0, 0.6f), R(3, 13), R(-10, 9)), 1.2f);
            }
            if (depth < -1.5f) shed += dt * 130;
            while (Tick(ref shed))
            {
                float k = R(0, 0.75f);
                Grain(new Vector3(x - vx * k * 0.7f, y - vy * k * 0.7f - R(0, 1.6f), R(-1.5f, 1.5f)), new Vector3(vx * R(0.3f, 0.7f), vy * 0.4f + R(-4, 1), R(-2, 2)), 1.4f);
                if (R(0, 1) < 0.13f) Puff(new Vector3(x - vx * k * 0.6f, y - vy * k * 0.6f - 1, 0), new Vector3(vx * 0.35f, R(-4, 0), R(-1, 1)), 1, 0.5f, 1.7f, 0.26f);
            }
            if (depth > 2) dig += dt * 46;
            while (Tick(ref dig))
            {
                float a = R(-1.5f, 1.5f);
                Spark(new Vector3(x + 1 + Mathf.Cos(a), y + Mathf.Sin(a) * 2.2f, R(-2.6f, -1)), new Vector3(-vx * R(0.1f, 0.4f), Mathf.Sin(a) * 9 + 12, 0), 0.5f, R(0.03f, 0.07f), Gold * 0.6f);
            }
            if (sim.BoostTimer > 0 && R(0, 1) < dt * 60)
                Emit(glow, new Vector3(x - R(0, 12), y + R(-2, 2), R(-2, 1.5f)), new Vector3(vx * 0.2f, 0, 0), 0.7f, R(2.6f, 4.8f), new Color(0.58f, 0.66f, 1), 0.36f);
            drift += dt * 26;
            while (Tick(ref drift))
            {
                float dx = x + R(-55, 130), z = -Mathf.Pow(R(0, 1), 1.6f) * 110 + 2;
                double h = dunes.Height3(dx, z);
                // Wind lifts sand where the crest falls away.
                if (dunes.Height3(dx + 4, z) > h - 0.4) continue;
                Puff(ModelSpace.Point(dx, h + 0.5, z), new Vector3(R(7, 14), R(1.8f, 3.2f), 0), R(1.6f, 3.2f), R(0.9f, 2), 2.4f, R(0.12f, 0.26f), 1.15f);
            }
            smoke += dt * 40;
            while (Tick(ref smoke))
            {
                foreach (var h in sim.Hazards)
                {
                    if (h.Kind != HazardKind.Dredger) continue;
                    float hx = (float)h.X, hy = (float)h.Y;
                    Puff(new Vector3(hx + R(4, 8), hy + 0.7f, R(-3.4f, 5)), new Vector3(R(1, 6), R(1, 4), R(-2, 1)), R(1.2f, 2.6f), 1, 2.8f, 0.5f, 0.9f);
                    if (R(0, 1) < 0.25f) Puff(new Vector3(hx + R(0, 1.6f), hy + 9, 2.8f), new Vector3(R(1, 3), R(4, 6), 0), 2.2f, 0.6f, 1.8f, 0.42f, 0.4f);
                    Grain(new Vector3(hx - 8, hy + 2.6f, R(-2.4f, 4)), new Vector3(R(-7, 2), R(3, 10), R(-5, 3)), 1.2f);
                }
            }
        }
    }
}
