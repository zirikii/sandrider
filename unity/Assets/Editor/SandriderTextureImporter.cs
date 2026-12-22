using System.IO;
using UnityEditor;
using UnityEngine;

namespace Sandrider.EditorTools
{
    /// <summary>Applies the right import settings to the generated textures from their file names.</summary>
    public sealed class SandriderTextureImporter : AssetPostprocessor
    {
        private void OnPreprocessTexture()
        {
            if (!assetPath.StartsWith("Assets/Textures/")) return;
            string name = Path.GetFileNameWithoutExtension(assetPath);
            bool normal = name.EndsWith("_normal"), mask = name.EndsWith("_mask"), sky = name.StartsWith("sky_");
            bool sprite = name == "plume_atlas" || name == "lumen_sprite" || name == "grain_dot";

            var importer = (TextureImporter)assetImporter;
            importer.textureType = normal ? TextureImporterType.NormalMap : TextureImporterType.Default;
            importer.sRGBTexture = !normal && !mask && name != "plume_atlas";
            importer.alphaSource = sprite ? TextureImporterAlphaSource.FromInput : TextureImporterAlphaSource.None;
            importer.alphaIsTransparency = sprite;
            importer.wrapMode = sprite ? TextureWrapMode.Clamp : TextureWrapMode.Repeat;
            importer.mipmapEnabled = !sky;
            importer.anisoLevel = sprite || sky ? 1 : 8;
            importer.maxTextureSize = 4096;
            importer.textureCompression = TextureImporterCompression.CompressedHQ;
        }
    }
}
