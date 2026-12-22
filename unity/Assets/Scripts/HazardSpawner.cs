using System;
using System.Collections.Generic;
using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>Keeps one animated view per simulated hazard. Placement itself lives in CourseGenerator.</summary>
    public sealed class HazardSpawner : MonoBehaviour
    {
        private const int Pads = 34;

        private abstract class View
        {
            public GameObject Root;
            public abstract void Animate(Hazard h, DuneField dunes, float time);
            public virtual void Release() => Destroy(Root);
        }

        private sealed class RockView : View
        {
            public Mesh Mesh;
            public override void Animate(Hazard h, DuneField dunes, float time) { }
            public override void Release()
            {
                Destroy(Mesh);
                base.Release();
            }
        }

        private sealed class DredgerView : View
        {
            public Transform Tilt, Drum;
            public readonly Transform[] Treads = new Transform[Pads * 2];
            public Transform Red, Amber;

            public override void Animate(Hazard h, DuneField dunes, float time)
            {
                Tilt.localRotation = ModelSpace.Rotation(0, 0, Math.Atan(dunes.Slope(h.X)) * 0.8);
                Drum.localRotation = ModelSpace.Rotation(0, 0, time * 3.4f);
                double roll = h.X / 23;
                for (int i = 0; i < Treads.Length; i++)
                {
                    double u = (double)(i % Pads) / Pads + roll;
                    var (x, y, angle) = Shapes.TrackPoint(u - Math.Floor(u));
                    Treads[i].SetLocalPositionAndRotation(ModelSpace.Point(x + 0.6, y, i < Pads ? 2.3 : -4.3), ModelSpace.Rotation(0, 0, angle));
                }
                Red.localScale = Vector3.one * (0.06f + 0.24f * Mathf.Pow(0.5f + 0.5f * Mathf.Sin(time * 6), 6));
                Amber.localScale = Vector3.one * (0.06f + 0.24f * Mathf.Pow(0.5f + 0.5f * Mathf.Sin(time * 6 + 2.4f), 6));
            }
        }

        private sealed class MothcraftView : View
        {
            public Transform Beam;
            public readonly List<(Transform wing, int side, float lag, float amp)> Wings = new List<(Transform, int, float, float)>();

            public override void Animate(Hazard h, DuneField dunes, float time)
            {
                foreach (var w in Wings) w.wing.localRotation = ModelSpace.Rotation(-w.side * (0.22f + w.amp * Mathf.Sin(time * 23 + h.Id - w.lag)), 0, 0);
                Root.transform.localRotation = ModelSpace.Rotation(0.1 * Math.Sin(h.Phase * 0.7), 0, 0.09 + 0.07 * Math.Sin(h.Phase));
                Beam.localRotation = ModelSpace.Rotation(0, 0, -0.35f + 0.4f * Mathf.Sin(time * 1.3f + h.Id));
            }
        }

        private SandriderAssets assets;
        private readonly Dictionary<int, View> views = new Dictionary<int, View>();
        private readonly HashSet<int> alive = new HashSet<int>();
        private readonly List<int> gone = new List<int>();

        public void Initialise(SandriderAssets a)
        {
            assets = a;
        }

        public void Clear()
        {
            foreach (var v in views.Values) v.Release();
            views.Clear();
        }

        public void Sync(SandriderSim sim, float time)
        {
            alive.Clear();
            foreach (var h in sim.Hazards)
            {
                alive.Add(h.Id);
                if (!views.TryGetValue(h.Id, out var view))
                {
                    view = Create(h);
                    views.Add(h.Id, view);
                }
                view.Root.transform.localPosition = ModelSpace.Point(h.X, h.Y, 0);
                view.Animate(h, sim.Dunes, time);
            }
            gone.Clear();
            foreach (int id in views.Keys) if (!alive.Contains(id)) gone.Add(id);
            foreach (int id in gone)
            {
                views[id].Release();
                views.Remove(id);
            }
        }

        private View Create(Hazard h)
        {
            switch (h.Kind)
            {
                case HazardKind.Ridge:
                case HazardKind.Shelf:
                    var data = Shapes.Basalt((uint)(h.Id * 7919 + 3), h.HalfW, h.HalfTop, Math.Max(h.Bottom, -32), h.Top);
                    var mesh = PbrMeshFactory.ToMesh(data, "Basalt");
                    return new RockView { Mesh = mesh, Root = ModelSpace.Child(transform, "Basalt", mesh, assets.basalt, Vector3.zero, Quaternion.identity) };
                case HazardKind.Dredger:
                    return CreateDredger();
                case HazardKind.Mothcraft:
                    return CreateMothcraft();
                default:
                    throw new ArgumentOutOfRangeException(nameof(h), h.Kind, null);
            }
        }

        private DredgerView CreateDredger()
        {
            var v = new DredgerView { Root = ModelSpace.Child(transform, "Dredger", Vector3.zero, Quaternion.identity) };
            v.Tilt = ModelSpace.Child(v.Root.transform, "Tilt", Vector3.zero, Quaternion.identity).transform;
            ModelSpace.Child(v.Tilt, "Hull", PbrMeshFactory.Get("DredgerHull", Shapes.DredgerHull), assets.hull, Vector3.zero, Quaternion.identity);
            ModelSpace.Child(v.Tilt, "Running gear", PbrMeshFactory.Get("DredgerDark", Shapes.DredgerDark), assets.hullDark, Vector3.zero, Quaternion.identity);
            ModelSpace.Child(v.Tilt, "Lamps", PbrMeshFactory.Get("DredgerLamps", Shapes.DredgerLamps), assets.lamp, Vector3.zero, Quaternion.identity, false);
            v.Drum = ModelSpace.Child(v.Tilt, "Drum", PbrMeshFactory.Get("Drum", Shapes.Drum), assets.hullDark, ModelSpace.Point(-7, 1.7, -1), Quaternion.identity).transform;
            var pad = PbrMeshFactory.Get("TreadPad", Shapes.TreadPad);
            for (int i = 0; i < v.Treads.Length; i++) v.Treads[i] = ModelSpace.Child(v.Tilt, "Tread", pad, assets.hullDark, Vector3.zero, Quaternion.identity).transform;
            var bulb = PbrMeshFactory.Get("Eye", () => Shapes.Sphere(1, 12, 8));
            v.Red = ModelSpace.Child(v.Tilt, "Beacon", bulb, assets.beaconRed, ModelSpace.Point(3.6, 8.7, -1.2), Quaternion.identity, false).transform;
            v.Amber = ModelSpace.Child(v.Tilt, "Beacon", bulb, assets.beaconAmber, ModelSpace.Point(-1.5, 6.9, 1.8), Quaternion.identity, false).transform;
            ModelSpace.Child(v.Tilt, "Beam", PbrMeshFactory.Get("BeamLong", () => Shapes.Beam(17, 3.2f)), assets.beam,
                ModelSpace.Point(-6.6, 4, 1.4), ModelSpace.Rotation(0, 0, -Mathf.PI / 2 - 0.12f), false);
            return v;
        }

        private MothcraftView CreateMothcraft()
        {
            var v = new MothcraftView { Root = ModelSpace.Child(transform, "Mothcraft", Vector3.zero, Quaternion.identity) };
            var root = v.Root.transform;
            ModelSpace.Child(root, "Body", PbrMeshFactory.Get("MothcraftBody", Shapes.MothcraftBody), assets.mothShell, Vector3.zero, Quaternion.identity);
            var lens = ModelSpace.Child(root, "Lens", PbrMeshFactory.Get("Eye", () => Shapes.Sphere(1, 12, 8)), assets.lamp, ModelSpace.Point(-1.95, -0.05, 0), Quaternion.identity, false);
            lens.transform.localScale = new Vector3(0.2f, 0.27f, 0.46f);
            var fore = PbrMeshFactory.Get("ForeWing", () => Shapes.MothWing(5.2, 2.7));
            var hind = PbrMeshFactory.Get("HindWing", () => Shapes.MothWing(3.1, 1.9));
            foreach (int side in new[] { 1, -1 })
            {
                foreach (bool front in new[] { true, false })
                {
                    var wing = ModelSpace.Child(root, "Wing", front ? fore : hind, assets.mothWing, ModelSpace.Point(front ? -0.1 : 0.95, 0.55, side * 0.45), Quaternion.identity).transform;
                    wing.localScale = new Vector3(1, 1, side);
                    v.Wings.Add((wing, side, front ? 0 : 0.9f, front ? 0.75f : 0.6f));
                }
            }
            v.Beam = ModelSpace.Child(root, "Beam", PbrMeshFactory.Get("BeamShort", () => Shapes.Beam(15, 3.4f)), assets.beam, ModelSpace.Point(-1.4, -0.5, 0), Quaternion.identity, false).transform;
            return v;
        }
    }
}
