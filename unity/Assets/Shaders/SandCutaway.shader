// The wall behind the trench: sediment strata over bedrock, lit by the skarn passing in front.
Shader "Sandrider/SandCutaway"
{
    Properties
    {
        [MainTexture] _BaseMap("Strata albedo", 2D) = "white" {}
        [Normal] _BumpMap("Strata normal", 2D) = "bump" {}
        _RockMap("Bedrock albedo", 2D) = "gray" {}
    }
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "SandriderCommon.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float4 _BaseMap_ST;
        CBUFFER_END

        TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);
        TEXTURE2D(_BumpMap); SAMPLER(sampler_BumpMap);
        TEXTURE2D(_RockMap); SAMPLER(sampler_RockMap);

        struct Attributes
        {
            float4 positionOS : POSITION;
            float2 uv : TEXCOORD0;
            float2 depth : TEXCOORD1;
        };

        struct Varyings
        {
            float4 positionCS : SV_POSITION;
            float3 uvDepth : TEXCOORD0;
            float3 positionWS : TEXCOORD1;
        };

        Varyings Vert(Attributes v)
        {
            Varyings o;
            o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
            o.positionCS = TransformWorldToHClip(o.positionWS);
            o.uvDepth = float3(TRANSFORM_TEX(v.uv, _BaseMap), v.depth.x);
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

            half4 Frag(Varyings i) : SV_Target
            {
                float2 uv = i.uvDepth.xy;
                float depth = i.uvDepth.z;
                float3 p = i.positionWS;
                float3 albedo = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, uv).rgb;
                float rockLine = 20.5 + 3.0 * ValueNoise(float2(p.x * 0.09, 2.0)) + 1.3 * ValueNoise(float2(p.x * 0.6, 7.0));
                float rock = smoothstep(rockLine - 0.35, rockLine + 0.35, depth);
                albedo = lerp(albedo, SAMPLE_TEXTURE2D(_RockMap, sampler_RockMap, uv * 1.3).rgb * 0.8, rock);
                albedo *= 0.34 + 0.8 * exp(-depth * 0.055);

                float3 n = UnpackNormal(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, uv));
                float3 N = normalize(float3(n.x, n.y, -n.z));

                float3 glow = 0;
                for (int k = 0; k < 6; k++)
                {
                    float d = distance(p, _SandGlow[k].xyz);
                    glow += float3(0.10, 0.62, 0.56) * _SandGlow[k].w * exp(-d * d * 0.045);
                }
                float3 emission = albedo * glow * 2.6;
                emission += albedo * float3(1.0, 0.55, 0.26) * 0.75 * exp(-depth * 0.16);
                emission += float3(0.95, 0.7, 0.35) * step(0.9965, Hash21(floor(p.xy * 9.0))) * (0.12 + length(glow));

                InputData input = MakeInputData(p, i.positionCS, N);
                float3 color = UniversalFragmentPBR(input, MakeSurface(albedo, 0, 0.95, exp(-depth * 0.03), emission)).rgb;
                return half4(ApplyHaze(color, p), 1);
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
