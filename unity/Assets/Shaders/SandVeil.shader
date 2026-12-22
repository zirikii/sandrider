// Thin front layer of sand, so the body reads as submerged. Clears around the head.
Shader "Sandrider/SandVeil"
{
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent-50" }

        Pass
        {
            Name "Veil"
            Tags { "LightMode" = "UniversalForward" }
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #include "SandriderCommon.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 depth : TEXCOORD1;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float4 positionDepth : TEXCOORD0;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                float3 p = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(p);
                o.positionDepth = float4(p, v.depth.x);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float3 p = i.positionDepth.xyz;
                float depth = i.positionDepth.w;
                float n = ValueNoise(p.xy * float2(0.22, 0.5) + float2(_SandState.x * 0.25, 0)) * 0.6 + ValueNoise(p.xy * float2(1.1, 2.3)) * 0.4;
                float edge = 0.55 + 0.5 * n;
                float lip = 1.0 - smoothstep(edge * 0.55, edge * 1.35, depth);
                float nearest = 1e3;
                for (int k = 0; k < 6; k++) nearest = min(nearest, distance(p.xy, _SandGlow[k].xy));
                float reveal = 1.0 - 0.55 * exp(-nearest * nearest * 0.02);
                float haze = (0.13 + 0.2 * n) * reveal * smoothstep(0.0, 2.0, depth);
                float3 color = lerp(float3(0.17, 0.075, 0.032), float3(0.42, 0.2, 0.085), lip) * (0.7 + 0.5 * n);
                return half4(color, saturate(max(lip * 0.97, haze)));
            }
            ENDHLSL
        }
    }
}
