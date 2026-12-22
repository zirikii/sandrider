// Type-checks the game's C# against Unity's published sources, for machines without the Editor.
// Each Unity assembly is its own compilation, so using something internal is an error here too.
// usage: dotnet run -- <repo> <UnityCsReference> <Graphics repo> <InputSystem package>
using System.Xml.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;

string repo = args[0], cs = args[1], gfx = Path.Combine(args[2], "Packages"), input = args[3];
// Unity compiles game code against .NET Standard 2.1, so newer APIs must fail here.
string packs = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(typeof(object).Assembly.Location)!, "../../../packs/NETStandard.Library.Ref"));
var framework = Directory.GetFiles(packs, "*.dll", SearchOption.AllDirectories).Select(p => (MetadataReference)MetadataReference.CreateFromFile(p)).ToArray();

string[] defines =
{
    "UNITY_6000_0_OR_NEWER", "UNITY_2023_3_OR_NEWER", "UNITY_2023_2_OR_NEWER", "UNITY_2023_1_OR_NEWER", "UNITY_2022_3_OR_NEWER", "UNITY_2022_2_OR_NEWER",
    "UNITY_2022_1_OR_NEWER", "UNITY_2021_3_OR_NEWER", "UNITY_2021_2_OR_NEWER", "UNITY_2021_1_OR_NEWER", "UNITY_2020_1_OR_NEWER", "UNITY_2019_4_OR_NEWER",
    "UNITY_EDITOR", "UNITY_EDITOR_WIN", "UNITY_STANDALONE", "UNITY_STANDALONE_WIN", "ENABLE_INPUT_SYSTEM", "ENABLE_AUDIO", "ENABLE_PARTICLE_SYSTEM",
};

IEnumerable<string> Project(string name)
{
    string dir = Path.Combine(cs, "Projects", "CSharp");
    return XDocument.Load(Path.Combine(dir, name)).Descendants().Where(e => e.Name.LocalName == "Compile")
        .Select(e => Path.GetFullPath(Path.Combine(dir, e.Attribute("Include")!.Value.Replace('\\', '/')))).Where(File.Exists);
}

// A folder's sources, minus any subfolder that has its own asmdef.
IEnumerable<string> Folder(string dir)
{
    foreach (string f in Directory.GetFiles(dir, "*.cs")) yield return f;
    foreach (string d in Directory.GetDirectories(dir))
    {
        if (d.EndsWith("~") || Directory.GetFiles(d, "*.asmdef").Length > 0) continue;
        foreach (string f in Folder(d)) yield return f;
    }
}

CSharpCompilation Compile(string name, IEnumerable<string> files, LanguageVersion version, params CSharpCompilation[] references)
{
    var options = CSharpParseOptions.Default.WithLanguageVersion(version).WithPreprocessorSymbols(defines);
    var trees = files.Distinct().AsParallel().Select(f => CSharpSyntaxTree.ParseText(File.ReadAllText(f), options, f)).ToArray();
    var c = CSharpCompilation.Create(name, trees, framework.Concat(references.Select(r => r.ToMetadataReference())),
        new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, allowUnsafe: true));
    Console.WriteLine($"{name}: {trees.Length} files");
    return c;
}

const LanguageVersion Any = LanguageVersion.Latest, Unity = LanguageVersion.CSharp9;
var engine = Compile("UnityEngine", Project("UnityEngine.csproj"), Any);
var editor = Compile("UnityEditor", Project("UnityEditor.csproj"), Any, engine);
var inputSystem = Compile("Unity.InputSystem", Folder(Path.Combine(input, "InputSystem")), Any, engine, editor);
var srp = Compile("Unity.RenderPipelines.Core.Runtime", Folder(Path.Combine(gfx, "com.unity.render-pipelines.core/Runtime")), Any, engine, editor);
var urp = Compile("Unity.RenderPipelines.Universal.Runtime", Folder(Path.Combine(gfx, "com.unity.render-pipelines.universal/Runtime")), Any, engine, editor, srp);

string scripts = Path.Combine(repo, "unity/Assets/Scripts");
var core = Compile("Sandrider.Core", Folder(Path.Combine(scripts, "Core")), Unity);
var game = Compile("Sandrider", Folder(scripts), Unity, engine, editor, inputSystem, core);
var tools = Compile("Sandrider.Editor", Folder(Path.Combine(repo, "unity/Assets/Editor")), Unity, engine, editor, srp, urp, core, game);

int errors = 0, warnings = 0;
foreach (var d in new[] { core, game, tools }.SelectMany(c => c.GetDiagnostics()))
{
    // CS0649: serialized fields are assigned by the Editor.
    if (d.Severity < DiagnosticSeverity.Warning || d.Id is "CS0649" or "CS1701" or "CS1702") continue;
    if (d.Severity == DiagnosticSeverity.Error) errors++; else warnings++;
    Console.WriteLine(d);
}
Console.WriteLine($"typecheck: {errors} errors, {warnings} warnings");
return errors == 0 ? 0 : 1;
