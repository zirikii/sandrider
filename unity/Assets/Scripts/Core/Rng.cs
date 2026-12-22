namespace Sandrider.Core
{
    /// <summary>mulberry32. Mirrors preview-3d/src/sim/rng.ts bit for bit.</summary>
    public struct Rng
    {
        public uint State;

        public Rng(uint seed)
        {
            State = seed;
        }

        public double Next()
        {
            unchecked
            {
                State += 0x6d2b79f5u;
                uint t = State;
                t = (t ^ (t >> 15)) * (t | 1u);
                t ^= t + (t ^ (t >> 7)) * (t | 61u);
                return (t ^ (t >> 14)) / 4294967296.0;
            }
        }

        public double Range(double min, double max)
        {
            return min + (max - min) * Next();
        }

        public float Range(float min, float max)
        {
            return (float)Range((double)min, (double)max);
        }

        public static uint Mix(uint seed, uint salt)
        {
            unchecked
            {
                uint h = seed ^ (salt * 0x9e3779b1u);
                h = (h ^ (h >> 16)) * 0x85ebca6bu;
                return h ^ (h >> 13);
            }
        }
    }
}
