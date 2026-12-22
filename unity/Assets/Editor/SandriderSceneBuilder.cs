using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using Object = UnityEngine.Object;

namespace Sandrider.EditorTools
{
    /// <summary>
    /// Generates everything Unity-specific from code: render pipeline, materials, asset table and scene.
    /// Runs by itself the first time the project opens; rerun from Sandrider > Rebuild scene.
    /// </summary>
    [InitializeOnLoad]
    public static class SandriderSceneBuilder
    {
        public const string ScenePath = Root + "/Sandrider.unity";
        private const string Root = "Assets/Generated";
        private const string UrpData = "Packages/com.unity.render-pipelines.universal/Runtime/Data/PostProcessData.asset";

        static SandriderSceneBuilder()
        {
            if (Application.isBatchMode || File.Exists(ScenePath)) return;
            EditorApplication.delayCall += Rebuild;
        }

        [MenuItem("Sandrider/Rebuild scene")]
        public static void Rebuild()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            Directory.CreateDirectory(Root + "/Materials");
            AssetDatabase.Refresh();
            BuildPipelineAssets();
            var assets = BuildAssetTable();
            BuildScene(assets, BuildVolumeProfile());
            AssetDatabase.SaveAssets();
            int missing = CountMissingReferences();
            if (missing > 0) throw new InvalidOperationException($"Sandrider scene has {missing} missing references; see the console.");
            Debug.Log("Sandrider scene is ready: press Play, or use Sandrider > Build Windows .exe.");
        }

        private static T Load<T>(string path) where T : Object
        {
            var asset = AssetDatabase.LoadAssetAtPath<T>(path);
            if (asset == null) throw new FileNotFoundException($"Sandrider needs {path} ({typeof(T).Name}).");
            return asset;
        }

        /// <summary>Overwrites in place so references from other generated assets survive a rebuild.</summary>
        private static T Save<T>(T fresh, string path) where T : Object
        {
            var existing = AssetDatabase.LoadAssetAtPath<T>(path);
            fresh.name = Path.GetFileNameWithoutExtension(path);
            if (existing == null)
            {
                AssetDatabase.CreateAsset(fresh, path);
                return fresh;
            }
            EditorUtility.CopySerialized(fresh, existing);
            Object.DestroyImmediate(fresh);
            EditorUtility.SetDirty(existing);
            return existing;
        }

        private static void BuildPipelineAssets()
        {
            var renderer = ScriptableObject.CreateInstance<UniversalRendererData>();
            renderer.postProcessData = Load<PostProcessData>(UrpData);
            renderer = Save(renderer, Root + "/SandriderRenderer.asset");
            ResourceReloader.ReloadAllNullIn(renderer, UniversalRenderPipelineAsset.packagePath);

            var pipeline = UniversalRenderPipelineAsset.Create(renderer);
            pipeline.supportsHDR = true;
            pipeline.supportsCameraDepthTexture = true;
            pipeline.msaaSampleCount = 4;
            pipeline.mainLightShadowmapResolution = 4096;
            pipeline.shadowDistance = 160;
            pipeline.shadowCascadeCount = 2;
            pipeline.cascade2Split = 0.45f;
            pipeline.maxAdditionalLightsCount = 4;
            pipeline = Save(pipeline, Root + "/SandriderPipeline.asset");
            var so = new SerializedObject(pipeline);
            Property(so, "m_SoftShadowsSupported").boolValue = true;
            so.ApplyModifiedPropertiesWithoutUndo();

            GraphicsSettings.defaultRenderPipeline = pipeline;
            int level = QualitySettings.GetQualityLevel();
            for (int i = 0; i < QualitySettings.names.Length; i++)
            {
                QualitySettings.SetQualityLevel(i, false);
                QualitySettings.renderPipeline = pipeline;
                QualitySettings.vSyncCount = 1;
            }
            QualitySettings.SetQualityLevel(level, true);
        }

        private static SerializedProperty Property(SerializedObject so, string name)
        {
            return so.FindProperty(name) ?? throw new MissingFieldException(so.targetObject.GetType().Name, name);
        }

        private static Color Hex(int rgb) => new Color32((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb, 255);

        /// <summary>HDR colour properties are read as linear, so convert before scaling.</summary>
        private static Color Glow(int rgb, float intensity)
        {
            var c = Hex(rgb).linear * intensity;
            c.a = 1;
            return c;
        }

        private static Material Make(string name, string shader, Action<Material> set)
        {
            var s = Load<Shader>($"Assets/Shaders/{shader}.shader");
            var m = new Material(s);
            set(m);
            return Save(m, $"{Root}/Materials/{name}.mat");
        }

        private static Texture2D Tex(string name) => Load<Texture2D>($"Assets/Textures/{name}.png");

        private static Material Pbr(string name, string set, Action<Material> tweak = null)
        {
            return Make(name, "PbrMask", m =>
            {
                m.SetTexture("_BaseMap", Tex(set + "_albedo"));
                m.SetTexture("_BumpMap", Tex(set + "_normal"));
                m.SetTexture("_MaskMap", Tex(set + "_mask"));
                tweak?.Invoke(m);
            });
        }

        private static Material Plain(string name, int color, float roughness, Color? emission = null, Action<Material> tweak = null)
        {
            return Make(name, "PbrMask", m =>
            {
                m.SetColor("_BaseColor", Hex(color));
                m.SetFloat("_Roughness", roughness);
                if (emission != null) m.SetColor("_EmissionColor", emission.Value);
                tweak?.Invoke(m);
            });
        }

        private static Material Sand(string name, float bulge)
        {
            return Make(name, "SandGlint", m =>
            {
                m.SetTexture("_BaseMap", Tex("sand_albedo"));
                m.SetTexture("_BumpMap", Tex("sand_normal"));
                m.SetTexture("_MaskMap", Tex("sand_mask"));
                m.SetFloat("_BulgeAmount", bulge);
            });
        }

        private static Material Particle(string name, string texture, float intensity, bool additive, float scatter, int order)
        {
            return Make(name, "VolumetricDust", m =>
            {
                m.SetTexture("_BaseMap", Tex(texture));
                m.SetFloat("_Intensity", intensity);
                m.SetFloat("_Scatter", scatter);
                m.SetFloat("_HazeAmount", scatter > 0 ? 1 : 0);
                m.SetFloat("_Softness", texture == "grain_dot" ? 0.1f : 1.6f);
                m.SetFloat("_DstBlend", (float)(additive ? BlendMode.One : BlendMode.OneMinusSrcAlpha));
                m.renderQueue = (int)RenderQueue.Transparent + order;
            });
        }

        private static SandriderAssets BuildAssetTable()
        {
            var a = ScriptableObject.CreateInstance<SandriderAssets>();
            a.tuning = Load<TextAsset>("Assets/Resources/tuning.json");
            a.hudFont = Load<Font>("Assets/Fonts/SairaCondensed-SemiBold.ttf");

            a.sand = Sand("Sand", 1);
            a.farSand = Sand("FarSand", 0);
            a.cutaway = Make("Cutaway", "SandCutaway", m =>
            {
                m.SetTexture("_BaseMap", Tex("strata_albedo"));
                m.SetTexture("_BumpMap", Tex("strata_normal"));
                m.SetTexture("_RockMap", Tex("basalt_albedo"));
            });
            a.veil = Make("Veil", "SandVeil", m => { });
            a.basalt = Pbr("Basalt", "basalt");

            a.armour = Pbr("Armour", "carapace", m => m.SetColor("_PulseColor", new Color(0.07f, 0.95f, 0.84f) * 0.95f));
            a.skull = Pbr("Skull", "carapace");
            a.horn = Plain("Horn", 0x8a5a3c, 0.42f, null, m => m.SetTexture("_BaseMap", Tex("carapace_albedo")));
            a.tooth = Plain("Tooth", 0xd8b48a, 0.48f, null, m =>
            {
                m.SetTexture("_BumpMap", Tex("carapace_normal"));
                m.SetFloat("_NormalStrength", 0.35f);
            });
            a.eye = Plain("Eye", 0x120a04, 0.2f, Glow(0xffa030, 5));
            a.throat = Make("Throat", "Glow", m => { });
            a.suit = Plain("Suit", 0x2b2a33, 0.72f);
            a.plate = Plain("Plate", 0xc9b394, 0.45f);
            a.leather = Plain("Leather", 0x4a2418, 0.65f);
            a.visor = Plain("Visor", 0x03100f, 0.1f, Glow(0x2ff0dc, 2.6f));
            a.cloak = Plain("Cloak", 0xa3202c, 0.8f, Glow(0x3a0508, 0.6f), m => m.SetFloat("_Cull", (float)CullMode.Off));

            a.hull = Pbr("Hull", "hull");
            a.hullDark = Pbr("HullDark", "hull", m => m.SetColor("_BaseColor", Hex(0x4a4540)));
            a.mothShell = Pbr("MothShell", "hull", m => m.SetColor("_BaseColor", Hex(0x8c7468)));
            a.mothWing = Plain("MothWing", 0xe0a060, 0.5f, Glow(0x9a4a18, 0.35f), m =>
            {
                m.SetTexture("_BaseMap", Tex("strata_albedo"));
                m.SetFloat("_Cull", (float)CullMode.Off);
            });
            a.lamp = Plain("Lamp", 0x201005, 1, Glow(0xffb45a, 5));
            a.beaconRed = Plain("BeaconRed", 0x200502, 1, Glow(0xff2a10, 26));
            a.beaconAmber = Plain("BeaconAmber", 0x200502, 1, Glow(0xffa020, 20));
            a.beam = Make("Beam", "Glow", m =>
            {
                m.SetColor("_Core", Glow(0xffb868, 0.2f));
                m.SetFloat("_Beam", 1);
                m.SetFloat("_DstBlend", (float)BlendMode.One);
                m.SetFloat("_ZWrite", 0);
                m.renderQueue = (int)RenderQueue.Transparent;
            });

            a.dust = Particle("Dust", "plume_atlas", 1, false, 1.5f, 10);
            a.grains = Particle("Grains", "grain_dot", 1, false, 1.5f, 11);
            a.mist = Particle("Mist", "lumen_sprite", 1, false, 0, 12);
            a.sparks = Particle("Sparks", "grain_dot", 2.4f, true, 0, 13);
            a.crystal = Plain("Crystal", 0xffe0a0, 0.15f, Glow(0xffb040, 3.6f));

            if (!a.IsComplete(out string missing)) throw new MissingReferenceException($"SandriderAssets.{missing} was not assigned.");
            return Save(a, Root + "/SandriderAssets.asset");
        }

        private static VolumeProfile BuildVolumeProfile()
        {
            string path = Root + "/SandriderGrade.asset";
            AssetDatabase.DeleteAsset(path);
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            AssetDatabase.CreateAsset(profile, path);

            var tone = Add<Tonemapping>(profile);
            tone.mode.Override(TonemappingMode.ACES);
            var bloom = Add<Bloom>(profile);
            bloom.threshold.Override(1);
            bloom.intensity.Override(0.45f);
            bloom.scatter.Override(0.62f);
            bloom.highQualityFiltering.Override(true);
            var color = Add<ColorAdjustments>(profile);
            color.postExposure.Override(0.16f);
            color.saturation.Override(8);
            var split = Add<SplitToning>(profile);
            split.shadows.Override(new Color(0.42f, 0.5f, 0.58f));
            split.highlights.Override(new Color(0.56f, 0.5f, 0.43f));
            var vignette = Add<Vignette>(profile);
            vignette.intensity.Override(0.32f);
            vignette.smoothness.Override(0.45f);
            var grain = Add<FilmGrain>(profile);
            grain.type.Override(FilmGrainLookup.Thin1);
            grain.intensity.Override(0.22f);
            var blur = Add<MotionBlur>(profile);
            blur.intensity.Override(0.12f);

            EditorUtility.SetDirty(profile);
            return profile;
        }

        private static T Add<T>(VolumeProfile profile) where T : VolumeComponent
        {
            var c = profile.Add<T>();
            c.hideFlags = HideFlags.HideInInspector | HideFlags.HideInHierarchy;
            AssetDatabase.AddObjectToAsset(c, profile);
            return c;
        }

        private static Light Directional(string name, Vector3 towardLight, Color linear, float intensity, LightShadows shadows)
        {
            var light = new GameObject(name).AddComponent<Light>();
            light.type = LightType.Directional;
            light.color = linear.gamma;
            light.intensity = intensity;
            light.shadows = shadows;
            light.transform.rotation = Quaternion.LookRotation(-towardLight);
            return light;
        }

        private static void BuildScene(SandriderAssets assets, VolumeProfile grade)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // Brightest light doubles as the main light. Higher and further round than the painted sun so near faces still read.
            var key = Directional("Key light", ModelSpace.Point(0.62, 0.52, -0.46), new Color(1, 0.66f, 0.38f), 1.46f, LightShadows.Soft);
            key.shadowBias = 0.05f;
            key.shadowNormalBias = 0.4f;
            Directional("Fill light", ModelSpace.Point(-0.4, 0.5, 1), Hex(0x8094c8).linear, 0.24f, LightShadows.None);

            RenderSettings.skybox = Make("DuskSky", "DuskSky", m => m.SetTexture("_BaseMap", Tex("sky_dusk")));
            RenderSettings.sun = key;
            RenderSettings.fog = false;
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = AmbientSky;
            RenderSettings.ambientEquatorColor = AmbientEquator;
            RenderSettings.ambientGroundColor = AmbientGround;
            RenderSettings.reflectionIntensity = 0.75f;

            var cameraObject = new GameObject("Main Camera") { tag = "MainCamera" };
            var camera = cameraObject.AddComponent<Camera>();
            camera.nearClipPlane = 0.5f;
            camera.farClipPlane = 2600;
            camera.fieldOfView = 42;
            camera.allowHDR = true;
            cameraObject.transform.position = new Vector3(-11, 14, -40);
            camera.GetUniversalAdditionalCameraData().renderPostProcessing = true;
            cameraObject.AddComponent<AudioListener>();
            var sound = cameraObject.AddComponent<ProceduralAudioController>();
            var chase = cameraObject.AddComponent<AdaptiveCameraController>();

            var volume = new GameObject("Grade").AddComponent<Volume>();
            volume.isGlobal = true;
            volume.sharedProfile = grade;

            var game = new GameObject("Sandrider").AddComponent<GameManager>();
            game.Wire(assets, chase, sound);

            EditorSceneManager.MarkSceneDirty(scene);
            if (!EditorSceneManager.SaveScene(scene, ScenePath)) throw new IOException($"Could not save {ScenePath}");
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
        }

        // Sky average plus the preview's hemisphere light, already divided by pi.
        private static readonly Color AmbientSky = new Color(0.43f, 0.315f, 0.33f);
        private static readonly Color AmbientEquator = new Color(0.57f, 0.37f, 0.28f);
        private static readonly Color AmbientGround = new Color(0.55f, 0.33f, 0.17f);

        /// <summary>Walks every serialized object reference in the scene and the generated assets.</summary>
        public static int CountMissingReferences()
        {
            int missing = 0;
            var objects = new List<Object>();
            foreach (var root in SceneManager.GetActiveScene().GetRootGameObjects())
            {
                foreach (var c in root.GetComponentsInChildren<Component>(true))
                {
                    if (c != null) objects.Add(c);
                    else
                    {
                        missing++;
                        Debug.LogError($"Missing script under {root.name}", root);
                    }
                }
            }
            foreach (string guid in AssetDatabase.FindAssets("", new[] { Root }))
            {
                string path = AssetDatabase.GUIDToAssetPath(guid);
                if (path.EndsWith(".unity") || AssetDatabase.IsValidFolder(path)) continue;
                foreach (var o in AssetDatabase.LoadAllAssetsAtPath(path)) if (o != null) objects.Add(o);
            }
            foreach (var o in objects)
            {
                var p = new SerializedObject(o).GetIterator();
                while (p.Next(true))
                {
                    if (p.propertyType != SerializedPropertyType.ObjectReference || p.objectReferenceValue != null || p.objectReferenceInstanceIDValue == 0) continue;
                    missing++;
                    Debug.LogError($"Missing reference: {o.name}.{p.propertyPath}", o);
                }
                if (o is Material m && (m.shader == null || ShaderUtil.ShaderHasError(m.shader)))
                {
                    missing++;
                    Debug.LogError($"Broken shader on {m.name}", m);
                }
            }
            return missing;
        }
    }
}
