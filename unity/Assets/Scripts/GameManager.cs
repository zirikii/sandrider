using System;
using Sandrider.Core;
using UnityEngine;
using UnityEngine.InputSystem;

namespace Sandrider
{
    /// <summary>Owns the simulation, feeds it the button, and fans its state and events out to the views.</summary>
    public sealed class GameManager : MonoBehaviour
    {
        private const string BestKey = "sandrider.best";
        private static readonly int SunDirId = Shader.PropertyToID("_SandSunDir");
        private static readonly int HazeId = Shader.PropertyToID("_SandHaze");
        private static readonly int StateId = Shader.PropertyToID("_SandState");

        [SerializeField] private SandriderAssets assets;
        [SerializeField] private AdaptiveCameraController chaseCamera;
        [SerializeField] private ProceduralAudioController audioController;
        [SerializeField] private WormController worm;
        [SerializeField] private DuneTerrainGenerator terrain;
        [SerializeField] private HazardSpawner hazards;
        [SerializeField] private LumenCloudSystem lumen;
        [SerializeField] private SandEffects effects;
        [SerializeField] private HudController hud;
        [Tooltip("0 picks a new course every launch.")]
        [SerializeField] private int seed;

        private SandriderSim sim;
        private double accumulator;
        private float clock;
        private bool playing;

        public SandriderSim Sim => sim;

        private void Start()
        {
            Application.targetFrameRate = -1;
            var tuning = JsonUtility.FromJson<Tuning>(assets.tuning.text);
            sim = new SandriderSim(seed != 0 ? (uint)seed : (uint)Environment.TickCount, tuning) { Best = PlayerPrefs.GetFloat(BestKey, 0) };

            Shader.SetGlobalVector(SunDirId, ModelSpace.Point(0.6, 0.17, -0.78).normalized);
            Shader.SetGlobalVector(HazeId, new Vector4(0.43f, 0.19f, 0.085f, 0.003f));

            terrain.Initialise(assets);
            worm.Initialise(assets, tuning);
            hazards.Initialise(assets);
            lumen.Initialise(assets);
            effects.Initialise(assets);
            hud.Initialise(sim, assets.hudFont);
            Rebuild();
            DynamicGI.UpdateEnvironment();
        }

        private static bool Pressed()
        {
            var keyboard = Keyboard.current;
            var mouse = Mouse.current;
            var pad = Gamepad.current;
            return keyboard != null && keyboard.spaceKey.isPressed
                || mouse != null && mouse.leftButton.isPressed
                || pad != null && (pad.buttonSouth.isPressed || pad.rightTrigger.ReadValue() > 0.3f);
        }

        private void Update()
        {
            var keyboard = Keyboard.current;
            if (keyboard != null && keyboard.escapeKey.wasPressedThisFrame) Application.Quit();

            bool pressed = Pressed();
            if (!playing && pressed)
            {
                playing = true;
                hud.SetPlaying(true);
                audioController.SetPlaying(true);
            }
            float dt = Mathf.Min(Time.deltaTime, 0.1f);
            if (playing)
            {
                sim.Hold = pressed;
                Advance(dt);
            }
            Present(dt);
        }

        private void Advance(float dt)
        {
            double tick = 1.0 / sim.T.tickRate;
            accumulator += dt;
            while (accumulator >= tick)
            {
                accumulator -= tick;
                sim.Step();
                for (int i = 0; i < sim.Events.Count; i++) Handle(sim.Events[i]);
                sim.Events.Clear();
            }
        }

        private void Rebuild()
        {
            terrain.SetDunes(sim.Dunes, (float)sim.X);
            hazards.Clear();
            effects.Clear();
            chaseCamera.Snap(sim);
        }

        private void Handle(SimEvent e)
        {
            hud.OnSimEvent(e);
            audioController.OnSimEvent(e, sim.Combo);
            float x = (float)e.X, y = (float)e.Y, value = (float)e.Value, vx = (float)sim.Vx;
            switch (e.Type)
            {
                case SimEventType.Breach:
                    effects.Breach(x, y, (float)sim.Dunes.Slope(e.X), Mathf.Max(8, value), vx);
                    chaseCamera.AddTrauma(Mathf.Min(0.55f, value / 70));
                    chaseCamera.Punch(value > sim.T.bigBreachSpeed ? -1 : -0.4f);
                    break;
                case SimEventType.Dive:
                    effects.Dive(x, y, value, vx, false);
                    chaseCamera.AddTrauma(0.24f);
                    break;
                case SimEventType.Clean:
                case SimEventType.Perfect:
                    effects.Dive(x, y, 26, vx, true);
                    chaseCamera.Punch(1);
                    break;
                case SimEventType.Lumen:
                    effects.LumenBurst(x, y, vx);
                    chaseCamera.Punch(1.4f);
                    break;
                case SimEventType.NearMiss:
                    effects.NearMiss(x, y, sim.Airborne ? -1 : 1);
                    chaseCamera.AddTrauma(0.45f);
                    break;
                case SimEventType.Sloppy:
                    chaseCamera.AddTrauma(0.5f);
                    break;
                case SimEventType.Crash:
                    effects.Impact(x, y, vx, (float)sim.Vy);
                    chaseCamera.AddTrauma(1);
                    PlayerPrefs.SetFloat(BestKey, (float)sim.Best);
                    break;
                case SimEventType.Restart:
                    Rebuild();
                    break;
                default:
                    throw new ArgumentOutOfRangeException(nameof(e), e.Type, null);
            }
        }

        private void Present(float dt)
        {
            // Effects keep moving a little through hit-stop and the crash freeze so those read as impact, not lag.
            float scale = Mathf.Max((float)sim.TimeScale, sim.Crashed ? 0.45f : 0.12f);
            float scaled = dt * scale;
            clock += scaled;
            terrain.Stream((float)sim.X);
            worm.Pose(sim, clock, Mathf.Max(scaled, 1e-4f));
            Shader.SetGlobalVector(StateId, new Vector4(clock, worm.GlowEnergy, (float)sim.X, 0));
            hazards.Sync(sim, clock);
            chaseCamera.Track(sim, dt);
            lumen.Sync(sim, clock, chaseCamera.transform);
            effects.SetTimeScale(scale);
            effects.Ambient(sim, scaled);
            audioController.Track(sim);
        }

#if UNITY_EDITOR
        /// <summary>Called by the scene builder.</summary>
        public void Wire(SandriderAssets a, AdaptiveCameraController cam, ProceduralAudioController sound)
        {
            assets = a;
            chaseCamera = cam;
            audioController = sound;
            worm = Part<WormController>("Skarn");
            terrain = Part<DuneTerrainGenerator>("Dunes");
            hazards = Part<HazardSpawner>("Hazards");
            lumen = Part<LumenCloudSystem>("Lumen");
            effects = Part<SandEffects>("Effects");
            hud = Part<HudController>("HUD");
        }

        private T Part<T>(string label) where T : Component
        {
            var go = new GameObject(label);
            go.transform.SetParent(transform, false);
            return go.AddComponent<T>();
        }
#endif
    }
}
