using System;

namespace Sandrider.Core
{
    /// <summary>Gameplay constants. Field names match shared/tuning.json exactly.</summary>
    [Serializable]
    public sealed class Tuning
    {
        public int tickRate;
        public double headRadius;
        public int segmentCount;
        public double segmentSpacing;
        public double cruiseSpeed;
        public double cruiseGainPerMeter;
        public double cruiseSpeedMax;
        public double speedRelax;
        public double speedMin;
        public double speedMax;
        public double airGravity;
        public double airDiveAccel;
        public double sandDigAccel;
        public double sandDigDrag;
        public double sandRiseAccel;
        public double sandPressureAccel;
        public double sandRiseDrag;
        public double softFloorDepth;
        public double softFloorStiffness;
        public double softFloorDamping;
        public double maxDepth;
        public double verticalSpeedMax;
        public double pressureChargeRate;
        public double pressureLeakRate;
        public double breachImpulse;
        public double breachSlopeGain;
        public double bigBreachSpeed;
        public double minAirTime;
        public double cleanMaxAngleDeg;
        public double perfectMaxAngleDeg;
        public double sloppyMinAngleDeg;
        public double cleanMinDownSlope;
        public double cleanSpeedBoost;
        public double perfectSpeedBoost;
        public double sloppySpeedKeep;
        public int comboMax;
        public double lumenRadius;
        public double lumenSpeedBoost;
        public double lumenBoostTime;
        public double lumenSlowmoTime;
        public double lumenSlowmoScale;
        public double nearMissDistance;
        public double hitStopTime;
        public double hitStopScale;
        public double restartDelay;
        public double scorePerMeter;
        public double scoreClean;
        public double scorePerfect;
        public double scoreLumen;
        public double scoreNearMiss;
        public double duneLongAmp;
        public double duneLongWave;
        public double duneMainAmp;
        public double duneMainWave;
        public double duneMainSkew;
        public double duneMinorAmp;
        public double duneMinorWave;
        public double spawnAhead;
        public double cullBehind;
        public double firstHazardX;
        public double firstLumenX;
        public double hazardGapStart;
        public double hazardGapEnd;
        public double hazardGapRampMeters;
        public double lumenGapMin;
        public double lumenGapMax;
    }
}
