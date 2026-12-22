// Replays shared/golden-trace.json through the Unity simulation code and
// compares it with what the browser simulation recorded.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using Sandrider.Core;

const double Tolerance = 1e-6;
string root = args.Length > 0 ? args[0] : Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../.."));
string shared = File.ReadAllText(Path.Combine(root, "shared/tuning.json"));
if (shared != File.ReadAllText(Path.Combine(root, "unity/Assets/Resources/tuning.json")))
    return Fail("unity/Assets/Resources/tuning.json differs from shared/tuning.json");

var options = new JsonSerializerOptions { IncludeFields = true };
var tuning = JsonSerializer.Deserialize<Tuning>(shared, options)!;
var golden = JsonSerializer.Deserialize<Golden>(File.ReadAllText(Path.Combine(root, "shared/golden-trace.json")), options)!;
double worst = 0;
int events = 0;
foreach (var g in golden.traces)
{
    var sim = new SandriderSim((uint)g.seed, tuning);
    var seen = new List<string>();
    int k = 0, s = 0;
    for (int i = 0; i < golden.ticks; i++)
    {
        if (k < g.toggles.Length && g.toggles[k] == i) { sim.Hold = !sim.Hold; k++; }
        sim.Step();
        foreach (var e in sim.Events) seen.Add($"{e.Tick}:{EventName(e.Type)}:{(e.Kind == HazardKind.None ? "" : e.Kind.ToString().ToLowerInvariant())}");
        sim.Events.Clear();
        if (i % 60 != 59) continue;
        double[] now = { sim.X, sim.Y, sim.Vx, sim.Vy, sim.Pressure, sim.Score, sim.Combo, sim.Run };
        for (int j = 0; j < now.Length; j++) worst = Math.Max(worst, Math.Abs(now[j] - g.samples[s][j]));
        s++;
    }
    if (!seen.SequenceEqual(g.events)) return Fail($"seed {g.seed}: events differ");
    events += seen.Count;
}
if (worst > Tolerance) return Fail($"state drifted by {worst:E2}");
Console.WriteLine($"parity ok: {golden.traces.Length} runs of {golden.ticks} ticks, {events} identical events, largest difference {worst:E1}");
return CheckShapes();

int CheckShapes()
{
    var port = new Dictionary<string, Func<MeshData>>
    {
        ["Ring"] = Shapes.Ring, ["Spine"] = () => Shapes.Blade(1.25, 1.35, 0.95, 0.13), ["Jaw"] = Shapes.Jaw, ["JawTeeth"] = Shapes.JawTeeth,
        ["ThroatTeeth"] = Shapes.ThroatTeeth, ["Skull"] = Shapes.Skull, ["Horn"] = () => Shapes.Horn(3.7, 0.3),
        ["Ridge"] = () => Shapes.Basalt(42, 7, 2.6, -32, 5), ["Shelf"] = () => Shapes.Basalt(43, 16, 11.5, -32, -8),
        ["DredgerHull"] = Shapes.DredgerHull, ["DredgerDark"] = Shapes.DredgerDark, ["DredgerLamps"] = Shapes.DredgerLamps, ["TreadPad"] = Shapes.TreadPad, ["Drum"] = Shapes.Drum,
        ["MothcraftBody"] = Shapes.MothcraftBody, ["MothWing"] = () => Shapes.MothWing(5.2, 2.7), ["Crystal"] = Shapes.Crystal,
        ["RiderSuit"] = Shapes.RiderSuit, ["RiderPlate"] = Shapes.RiderPlate, ["RiderVisor"] = Shapes.RiderVisor, ["RiderSaddle"] = Shapes.RiderSaddle, ["Hook"] = Shapes.Hook,
    };
    var want = JsonSerializer.Deserialize<Dictionary<string, Measure>>(File.ReadAllText(Path.Combine(root, "shared/golden-shapes.json")), options)!;
    bool ok = true;
    foreach (var (name, w) in want)
    {
        var m = port[name]();
        double[] box =
        {
            m.Positions.Min(p => p.X), m.Positions.Min(p => p.Y), m.Positions.Min(p => p.Z),
            m.Positions.Max(p => p.X), m.Positions.Max(p => p.Y), m.Positions.Max(p => p.Z),
        };
        double off = box.Zip(w.min.Concat(w.max), (a, b) => Math.Abs(a - b)).Max();
        double size = w.max.Zip(w.min, (a, b) => a - b).Max();
        double area = Math.Abs(m.Area() / w.area - 1), volume = Math.Abs(m.SignedVolume() - w.volume) / Math.Max(Math.Abs(w.volume), 1e-3);
        bool good = off < 0.02 * size && area < 0.03 && volume < 0.05;
        ok &= good;
        if (!good) Console.Error.WriteLine($"  {name}: bounds off {off:F3}, area {area:P1}, volume {m.SignedVolume():F4} vs {w.volume:F4}");
    }
    if (!ok) return Fail("shapes differ");
    Console.WriteLine($"shapes ok: {want.Count} meshes match in bounds, area and signed volume");
    return 0;
}

static string EventName(SimEventType t) => t switch
{
    SimEventType.Spice => "lumen",
    SimEventType.NearMiss => "nearMiss",
    _ => t.ToString().ToLowerInvariant(),
};

static int Fail(string why)
{
    Console.Error.WriteLine("parity FAILED: " + why);
    return 1;
}

public sealed class Golden { public int ticks; public Trace[] traces = Array.Empty<Trace>(); }
public sealed class Trace { public int seed; public int[] toggles = Array.Empty<int>(); public double[][] samples = Array.Empty<double[]>(); public string[] events = Array.Empty<string>(); }
public sealed class Measure { public double[] min = Array.Empty<double>(); public double[] max = Array.Empty<double>(); public double area, volume; }
