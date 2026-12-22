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
return 0;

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
