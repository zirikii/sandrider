using Sandrider.Core;
using UnityEngine;

namespace Sandrider
{
    /// <summary>Plays the synthesised score. Sits beside the AudioListener so OnAudioFilterRead writes the final mix.</summary>
    public sealed class ProceduralAudioController : MonoBehaviour
    {
        private Synth synth;

        private void Awake()
        {
            synth = new Synth(AudioSettings.outputSampleRate);
        }

        public void SetPlaying(bool on) => synth.SetPlaying(on);
        public void Track(SandriderSim sim) => synth.Track(sim);
        public void OnSimEvent(SimEvent e, int combo) => synth.OnSimEvent(e, combo);

        // The audio thread can call in before Awake has run.
        private void OnAudioFilterRead(float[] data, int channels) => synth?.Render(data, channels);
    }
}
