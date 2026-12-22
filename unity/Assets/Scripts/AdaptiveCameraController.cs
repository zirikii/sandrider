using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>Side-on chase camera: pulls back with height and speed, dips and tilts on dives, shakes on impact.</summary>
    [RequireComponent(typeof(Camera))]
    public sealed class AdaptiveCameraController : MonoBehaviour
    {
        private Camera cam;
        private Vector3 position, look;
        private float distance = 36, roll, trauma, kick, clock;

        private void Awake()
        {
            cam = GetComponent<Camera>();
        }

        public void AddTrauma(float v) => trauma = Mathf.Min(1, trauma + v);
        public void Punch(float v) => kick = v;

        public void Snap(SandriderSim sim)
        {
            trauma = 0;
            Track(sim, 10);
        }

        private static float Ease(float dt, float rate) => 1 - Mathf.Exp(-rate * dt);

        private float Noise(float f, float o)
        {
            return Mathf.Sin(clock * f + o) * 0.6f + Mathf.Sin(clock * f * 1.73f + o * 2.1f) * 0.4f;
        }

        public void Track(SandriderSim sim, float dt)
        {
            clock += Mathf.Min(dt, 0.1f);
            float x = (float)sim.X, y = (float)sim.Y, depth = (float)sim.Depth;
            float ground = (float)sim.Dunes.Height(x + 8);
            float altitude = Mathf.Max(0, -depth), deep = Mathf.Max(0, depth);
            float speed = ((float)sim.Vx - 27) / 40;

            distance += (38 + Mathf.Min(altitude, 34) * 0.62f + deep * 0.12f + speed * 7 - distance) * Ease(dt, 2.4f);
            float focus = depth > 0 ? ground * 0.5f + y * 0.5f : ground * 0.42f + y * 0.58f;

            // x tracks rigidly so the skarn holds its place on screen; y and z breathe.
            position.x = x - 5 - distance * 0.16f;
            position.y += (focus + 5.5f + distance * 0.1f - deep * 0.22f - position.y) * Ease(dt, 5);
            position.z += (-distance - position.z) * Ease(dt, 4);
            look.x = x + 11 + speed * 5;
            look.y += (focus + 0.5f - look.y) * Ease(dt, 6);
            look.z = 3;

            roll += (Mathf.Clamp(-(float)sim.Vy * 0.0016f, -0.06f, 0.06f) - roll) * Ease(dt, 3.5f);
            trauma = Mathf.Max(0, trauma - dt * 1.5f);
            kick *= Mathf.Exp(-6 * dt);

            float s = trauma * trauma;
            transform.position = position + new Vector3(Noise(47, 1) * 1.3f, Noise(53, 4) * 1.5f, Noise(41, 2)) * s;
            transform.LookAt(look + new Vector3(Noise(39, 7), Noise(44, 3), 0) * s, Vector3.up);
            transform.Rotate(0, 0, (roll + Noise(35, 9) * s * 0.035f) * Mathf.Rad2Deg, Space.Self);
            cam.fieldOfView = 42 + Mathf.Max(0, speed) * 8 - kick * 5;
        }
    }
}
