using UnityEngine;

namespace Sandrider
{
    /// <summary>
    /// The simulation and shapes use right-handed axes with +z toward the camera;
    /// Unity is left-handed with +z into the scene. Everything crosses here.
    /// </summary>
    public static class ModelSpace
    {
        public static Vector3 Point(double x, double y, double z) => new Vector3((float)x, (float)y, (float)-z);

        /// <summary>Intrinsic x, y, z rotation in radians, given in model axes.</summary>
        public static Quaternion Rotation(double x, double y, double z)
        {
            var q = Quaternion.AngleAxis((float)x * Mathf.Rad2Deg, Vector3.right)
                * Quaternion.AngleAxis((float)y * Mathf.Rad2Deg, Vector3.up)
                * Quaternion.AngleAxis((float)z * Mathf.Rad2Deg, Vector3.forward);
            return new Quaternion(-q.x, -q.y, q.z, q.w);
        }

        /// <summary>x axis along <paramref name="forward"/>, rolled only within the plane of travel, so vertical dives never flip.</summary>
        public static Quaternion Facing(Vector3 forward)
        {
            var up = Vector3.Cross(Vector3.forward, forward).normalized;
            return Quaternion.LookRotation(Vector3.Cross(forward, up), up);
        }

        public static GameObject Child(Transform parent, string name, Vector3 position, Quaternion rotation)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.SetLocalPositionAndRotation(position, rotation);
            return go;
        }

        public static GameObject Child(Transform parent, string name, Mesh mesh, Material material, Vector3 position, Quaternion rotation, bool shadows = true)
        {
            var go = Child(parent, name, position, rotation);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = material;
            r.shadowCastingMode = shadows ? UnityEngine.Rendering.ShadowCastingMode.On : UnityEngine.Rendering.ShadowCastingMode.Off;
            r.receiveShadows = shadows;
            return go;
        }
    }
}
