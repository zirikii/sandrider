using UnityEngine;

namespace Sandrider
{
    /// <summary>Every asset the game needs, filled in by SandriderSceneBuilder. Nothing is looked up by name at runtime.</summary>
    public sealed class SandriderAssets : ScriptableObject
    {
        public TextAsset tuning;
        public Font hudFont;

        [Header("World")]
        public Material sand;
        public Material farSand;
        public Material cutaway;
        public Material veil;
        public Material basalt;

        [Header("Skarn and rider")]
        public Material armour;
        public Material skull;
        public Material horn;
        public Material tooth;
        public Material eye;
        public Material throat;
        public Material suit;
        public Material plate;
        public Material leather;
        public Material visor;
        public Material cloak;

        [Header("Machines")]
        public Material hull;
        public Material hullDark;
        public Material mothShell;
        public Material mothWing;
        public Material lamp;
        public Material beaconRed;
        public Material beaconAmber;
        public Material beam;

        [Header("Effects")]
        public Material dust;
        public Material grains;
        public Material sparks;
        public Material mist;
        public Material crystal;

        public bool IsComplete(out string missing)
        {
            foreach (var f in GetType().GetFields())
            {
                if (!typeof(Object).IsAssignableFrom(f.FieldType) || (Object)f.GetValue(this) != null) continue;
                missing = f.Name;
                return false;
            }
            missing = null;
            return true;
        }
    }
}
