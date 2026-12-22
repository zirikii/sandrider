using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Sandrider.EditorTools
{
    /// <summary>
    /// Builds Builds/Windows/Sandrider.exe from the menu, or headless:
    /// Unity.exe -batchmode -quit -projectPath unity -executeMethod Sandrider.EditorTools.BuildWindows.Build
    /// </summary>
    public static class BuildWindows
    {
        private const string Output = "Builds/Windows/Sandrider.exe";

        [MenuItem("Sandrider/Build Windows .exe")]
        public static void Build()
        {
            SandriderSceneBuilder.Rebuild();
            Directory.CreateDirectory(Path.GetDirectoryName(Output));
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { SandriderSceneBuilder.ScenePath },
                locationPathName = Output,
                target = BuildTarget.StandaloneWindows64,
                targetGroup = BuildTargetGroup.Standalone,
                options = BuildOptions.None,
            });
            // In batch mode this turns into a non-zero exit code.
            if (report.summary.result != BuildResult.Succeeded) throw new BuildFailedException($"Windows build failed with {report.summary.totalErrors} errors.");
            Debug.Log($"Built {Path.GetFullPath(Output)} ({report.summary.totalSize / 1048576} MB)");
            if (!Application.isBatchMode) EditorUtility.RevealInFinder(Output);
        }
    }
}
