// Dune surface: rippled PBR sand with baked crest shadows, a bulge that rises
// over the body below, sun-side forward scatter and view-dependent grain glint.
Shader "Sandrider/SandGlint"
{
    Properties
    {
        [MainTexture] _BaseMap("Albedo", 2D) = "white" {}
        [Normal] _BumpMap("Normal", 2D) = "bump" {}
        _MaskMap("Mask (R sparkle, G roughness)", 2D) = "white" {}
        _NormalStrength("Normal strength", Range(0, 2)) = 0.9
        _GlintStrength("Glint strength", Range(0, 6)) = 2.4
        _BulgeAmount("Bulge amount", Range(0, 1)) = 1
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "SandriderCommon.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float4 _BaseMap_ST;
            float _NormalStrength;
            float _GlintStrength;
            float _BulgeAmount;
        CBUFFER_END

        TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
        TEXTURE2D(_BumpMap); SAMPLER(sampler_BumpMap);
        TEXTURE2D(_MaskMap); SAMPLER(sampler_MaskMap);

        struct Attributes
        {
            float4 positionOS : POSITION;
            float3 normalOS : NORMAL;
            float2 uv : TEXCOORD0;
            float4 color : COLOR;
        };

        struct Varyings
        {
            float4 positionCS : SV_POSITION;
            float2 uv : TEXCOORD0;
            float3 positionWS : TEXCOORD1;
            float3 normalWS : TEXCOORD2;
            float shade : TEXCOORD3;
        };

        float Bulge(float2 p)
        {
            float b = 0;
            for (int i = 0; i < 6; i++)
            {
                float dx = (p.x - _SandBulge[i].x) / max(_SandBulge[i].z, 0.01);
                float dz = p.y / 3.4;
                b = max(b, _SandBulge[i].y * exp(-dx * dx - dz * dz));
            }
            return b * _BulgeAmount;
        }

        Varyings Vert(Attributes v)
        {
            Varyings o;
            float3 p = TransformObjectToWorld(v.positionOS.xyz);
            float gx = Bulge(p.xz + float2(0.35, 0)) - Bulge(p.xz - float2(0.35, 0));
            float gz = Bulge(p.xz + float2(0, 0.35)) - Bulge(p.xz - float2(0, 0.35));
            p.y += Bulge(p.xz);
            o.positionWS = p;
            o.normalWS = normalize(TransformObjectToWorldNormal(v.normalOS) + float3(-gx, 0, -gz) / 0.7);
            o.positionCS = TransformWorldToHClip(p);
            o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
            o.shade = v.color.r;
            return o;
        }
        ENDHLSL

        Pass
        {
            Name "ForwardLit"
            Tags { "LightMode" = "UniversalForward" }
            Cull Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile _ _ADDITIONAL_LIGHTS_VERTEX _ADDITIONAL_LIGHTS
            #pragma multi_compile _ _FORWARD_PLUS
            #pragma multi_compile_fragment _ _SHADOWS_SOFT _SHADOWS_SOFT_LOW _SHADOWS_SOFT_MEDIUM _SHADOWS_SOFT_HIGH

            half4 Frag(Varyings i, bool front : SV_IsFrontFace) : SV_Target
            {
                float3 V = GetWorldSpaceNormalizeViewDir(i.positionWS);
                float3 N = normalize(i.normalWS);
                float dist = distance(_WorldSpaceCameraPos, i.positionWS);

                float3 fine = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv).rgb;
                float3 broad = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv.yx * 0.137 + 0.31).rgb;
                float3 albedo = fine * (0.42 + broad * 1.35);
                albedo *= lerp(float3(0.86, 0.78, 0.76), float3(1.1, 1.05, 0.98), ValueNoise(i.positionWS.xz * 0.035));
                albedo *= front ? 1.0 : 0.28;

                float2 nA = UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, i.uv)).xy;
                float2 nB = UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, i.uv * 3.7 + 0.17)).xy;
                float2 n = (nA + nB * 0.45) * _NormalStrength * clamp(1.0 - dist / 170.0, 0.12, 1.0);
                float3 T = normalize(float3(N.y, -N.x, 0));
                float3 B = cross(T, N);
                float3 bumped = normalize(T * n.x + B * n.y + N);
                bumped = front ? bumped : -bumped;

                float4 mask = SAMPLE_TEXTURE2D(_MaskMap, sampler_MaskMap, i.uv);
                float shade = i.shade;

                float graze = pow(1.0 - saturate(dot(N, V)), 3.0);
                float toward = pow(saturate(dot(-V, _SandSunDir.xyz)), 2.0);
                float3 extra = float3(1.0, 0.56, 0.24) * graze * toward * shade * 0.75;

                float sparkle = SAMPLE_TEXTURE2D(_MaskMap, sampler_MaskMap, i.uv * 2.3 + V.xy * 0.05).r;
                float facet = Hash21(floor(i.positionWS.xz * 26.0));
                float flash = smoothstep(0.86, 1.0, frac(facet + dot(V, float3(3.1, 5.7, 2.3))));
                extra += float3(1.0, 0.86, 0.62) * sparkle * flash * saturate(1.0 - dist / 75.0) * (0.35 + shade) * _GlintStrength;

                InputData input = MakeInputData(i.positionWS, i.positionCS, bumped);
                SurfaceData surface = MakeSurface(albedo, 0, mask.g, lerp(0.45, 1.0, shade), extra);
                float3 color = UniversalFragmentPBR(input, surface).rgb;
                // Crest shadows are baked per vertex; take the sun back out where they fall.
                Light sun = GetMainLight(input.shadowCoord);
                color -= albedo * sun.color * saturate(dot(bumped, sun.direction)) * sun.shadowAttenuation * (1.0 - lerp(0.05, 1.0, shade)) * 0.96;
                return half4(ApplyHaze(max(color, 0), i.positionWS), 1);
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            ZWrite On
            ColorMask R
            Cull Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment FragDepth
            half4 FragDepth(Varyings i) : SV_Target { return i.positionCS.z; }
            ENDHLSL
        }
    }
}
