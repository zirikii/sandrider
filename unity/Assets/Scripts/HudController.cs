using System;
using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>Score, combo, pressure and callouts. Immediate-mode, so there are no UI assets to go missing.</summary>
    public sealed class HudController : MonoBehaviour
    {
        private static readonly Color Sand = new Color(1, 0.89f, 0.74f);
        private static readonly Color Amber = new Color(1, 0.69f, 0.32f);
        private static readonly Color Teal = new Color(0.37f, 0.94f, 0.86f);
        private static readonly Color Alarm = new Color(1, 0.35f, 0.21f);

        private SandriderSim sim;
        private Font font;
        private GUIStyle style;
        private string call = "";
        private Color callColor;
        private float callTimer, pop, flash;
        private Color flashColor;
        private bool playing;

        public void Initialise(SandriderSim source, Font hudFont)
        {
            sim = source;
            font = hudFont;
        }

        public void SetPlaying(bool on) => playing = on;

        private void Call(string text, Color color, float time = 0.9f)
        {
            call = text;
            callColor = color;
            callTimer = time;
        }

        private void Flash(Color c, float amount)
        {
            flashColor = c;
            flash = amount;
        }

        private static string Name(HazardKind kind)
        {
            switch (kind)
            {
                case HazardKind.Ridge: return "basalt";
                case HazardKind.Shelf: return "buried basalt";
                case HazardKind.Dredger: return "dredger";
                case HazardKind.Mothcraft: return "mothcraft";
                case HazardKind.None: return "";
                default: throw new ArgumentOutOfRangeException(nameof(kind), kind, null);
            }
        }

        public void OnSimEvent(SimEvent e)
        {
            string points = "+" + Math.Round(e.Value);
            switch (e.Type)
            {
                case SimEventType.Clean:
                    pop = 1;
                    Flash(Amber, 0.08f);
                    Call("Clean entry " + points, Sand);
                    break;
                case SimEventType.Perfect:
                    pop = 1.5f;
                    Flash(Amber, 0.12f);
                    Call("Perfect entry " + points, Amber);
                    break;
                case SimEventType.Lumen:
                    Flash(new Color(0.4f, 0.6f, 1), 0.16f);
                    Call("Lumen surge " + points, Teal);
                    break;
                case SimEventType.NearMiss:
                    Flash(Teal, 0.1f);
                    Call("Near miss " + points, Teal);
                    break;
                case SimEventType.Sloppy:
                    Call("Rough landing", Alarm, 0.7f);
                    break;
                case SimEventType.Crash:
                    Flash(Alarm, 0.5f);
                    Call("Hit " + Name(e.Kind), Alarm, 1.1f);
                    break;
                case SimEventType.Breach:
                case SimEventType.Dive:
                case SimEventType.Restart:
                    break;
                default:
                    throw new ArgumentOutOfRangeException(nameof(e), e.Type, null);
            }
        }

        private void Update()
        {
            callTimer -= Time.deltaTime;
            pop *= Mathf.Exp(-8 * Time.deltaTime);
            flash *= Mathf.Exp(-9 * Time.deltaTime);
        }

        private void Text(Rect r, string text, int size, Color color, TextAnchor anchor)
        {
            style.fontSize = size;
            style.alignment = anchor;
            style.normal.textColor = new Color(0.12f, 0.04f, 0, 0.55f * color.a);
            GUI.Label(new Rect(r.x + 2, r.y + 3, r.width, r.height), text, style);
            style.normal.textColor = color;
            GUI.Label(r, text, style);
        }

        private static void Fill(Rect r, Color c)
        {
            GUI.color = c;
            GUI.DrawTexture(r, Texture2D.whiteTexture);
            GUI.color = Color.white;
        }

        private void OnGUI()
        {
            if (sim == null || Event.current.type != EventType.Repaint) return;
            style ??= new GUIStyle { font = font, clipping = TextClipping.Overflow };
            if (flash > 0.004f) Fill(new Rect(0, 0, Screen.width, Screen.height), new Color(flashColor.r, flashColor.g, flashColor.b, flash));

            float k = Screen.height / 1080f, w = Screen.width / k;
            GUI.matrix = Matrix4x4.Scale(new Vector3(k, k, 1));
            if (!playing)
            {
                Text(new Rect(130, 150, 1200, 210), "Sandrider", 210, Sand, TextAnchor.UpperLeft);
                Text(new Rect(136, 400, 1200, 50), "Hold to dive. Release to breach. Land along a falling slope to build your combo.", 36, Sand, TextAnchor.UpperLeft);
                Text(new Rect(136, 462, 1200, 50), "Press Space, click, or gamepad A to ride", 36, Amber, TextAnchor.UpperLeft);
                return;
            }
            Text(new Rect(54, 34, 700, 90), Math.Floor(sim.Score).ToString("N0"), 84, Sand, TextAnchor.UpperLeft);
            Text(new Rect(58, 130, 700, 40), $"{Math.Floor(sim.X):0} m     best {Math.Floor(sim.Best):N0}", 28, Sand, TextAnchor.UpperLeft);
            if (sim.Combo > 0)
            {
                Text(new Rect(w - 454, 28, 400, 110), "x" + sim.Multiplier, Mathf.RoundToInt(96 * (1 + pop * 0.35f)), Amber, TextAnchor.UpperRight);
                Text(new Rect(w - 454, 142, 400, 40), "combo", 28, Sand, TextAnchor.UpperRight);
            }
            Text(new Rect(58, 974, 300, 40), "Pressure", 26, Sand, TextAnchor.UpperLeft);
            Fill(new Rect(58, 1016, 340, 10), new Color(1, 0.89f, 0.74f, 0.22f));
            Fill(new Rect(58, 1016, 340 * (float)sim.Pressure, 10), Teal);
            if (callTimer > 0)
            {
                callColor.a = Mathf.Clamp01(callTimer * 4);
                Text(new Rect(0, 220, w, 80), call, 62, callColor, TextAnchor.UpperCenter);
            }
        }
    }
}
