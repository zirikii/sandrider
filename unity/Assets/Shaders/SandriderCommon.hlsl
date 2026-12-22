#ifndef SANDRIDER_COMMON_INCLUDED
#define SANDRIDER_COMMON_INCLUDED

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

// Set once per frame by GameManager.
float4 _SandSunDir;      // toward the visible sun
float4 _SandHaze;        // rgb colour, a density
float4 _SandState;       // x time, y glow energy, z head x
float4 _SandGlow[6];     // xyz position, w strength
float4 _SandBulge[6];    // x position, y height, z width

float Hash21(float2 p)
{
    p = frac(p * float2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return frac(p.x * p.y);
}

float ValueNoise(float2 p)
{
    float2 i = floor(p), f = frac(p);
    f = f * f * (3.0 - 2.0 * f);
    return lerp(lerp(Hash21(i), Hash21(i + float2(1, 0)), f.x), lerp(Hash21(i + float2(0, 1)), Hash21(i + 1.0), f.x), f.y);
}

float3 ApplyHaze(float3 color, float3 positionWS)
{
    float3 ray = positionWS - _WorldSpaceCameraPos;
    float dist = length(ray);
    ray /= max(dist, 1e-4);
    float low = exp(-max(positionWS.y + 6.0, 0.0) * 0.018);
    float amount = 1.0 - exp(-pow(max(dist * _SandHaze.a, 0.0), 1.25) * (0.35 + 0.65 * low));
    float toward = saturate(dot(ray, _SandSunDir.xyz));
    float3 haze = _SandHaze.rgb * (0.75 + 0.5 * toward) + float3(0.95, 0.5, 0.19) * pow(toward, 14.0) * 0.5;
    return lerp(color, haze, min(amount, 0.97));
}

InputData MakeInputData(float3 positionWS, float4 positionCS, float3 normalWS)
{
    InputData d = (InputData)0;
    d.positionWS = positionWS;
    d.positionCS = positionCS;
    d.normalWS = normalWS;
    d.viewDirectionWS = GetWorldSpaceNormalizeViewDir(positionWS);
    d.shadowCoord = TransformWorldToShadowCoord(positionWS);
    d.bakedGI = SampleSH(normalWS);
    d.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(positionCS);
    d.shadowMask = half4(1, 1, 1, 1);
    return d;
}

SurfaceData MakeSurface(float3 albedo, float metallic, float roughness, float occlusion, float3 emission)
{
    SurfaceData s = (SurfaceData)0;
    s.albedo = albedo;
    s.metallic = metallic;
    s.smoothness = 1.0 - roughness;
    s.occlusion = occlusion;
    s.emission = emission;
    s.normalTS = half3(0, 0, 1);
    s.alpha = 1;
    return s;
}

#endif
