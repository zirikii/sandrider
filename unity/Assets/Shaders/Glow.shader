// Unlit HDR glow. _Beam 0: the folded throat. _Beam 1: additive searchlight cones.
Shader "Sandrider/Glow"
{
    Properties
    {
        [HDR] _Core("Core", Color) = (2.6, 1.25, 0.32, 1)
        [HDR] _Rim("Rim", Color) = (0.05, 0.42, 0.42, 1)
        _Beam("Beam", Range(0, 1)) = 0
        [Enum(UnityEngine.Rendering.BlendMode)] _DstBlend("Destination blend", Float) = 0
        [Enum(Off, 0, On, 1)] _ZWrite("Depth write", Float) = 1
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        Pass
        {
            Name "Glow"
            Tags { "LightMode" = "UniversalForward" }
            Blend One [_DstBlend]
            ZWrite [_ZWrite]
            Cull Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #include "SandriderCommon.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _Core;
                float4 _Rim;
                float _Beam;
                float _DstBlend;
                float _ZWrite;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                float3 normalWS : TEXCOORD1;
                float3 positionWS : TEXCOORD2;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.uv = v.uv;
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float facing = pow(abs(dot(normalize(i.normalWS), GetWorldSpaceNormalizeViewDir(i.positionWS))), 1.6);
                float3 beam = _Core.rgb * facing * (1.0 - i.uv.y) * (1.0 - i.uv.y);

                float2 q = i.uv * 2.0 - 1.0;
                float r = length(q);
                float folds = 0.55 + 0.45 * sin(atan2(q.y, q.x) * 14.0 + sin(r * 11.0 - _SandState.x * 3.0) * 1.4);
                float3 throat = lerp(_Core.rgb, _Rim.rgb, smoothstep(0.05, 0.75, r)) * folds * _SandState.y * (1.05 - r * 0.8);
                return half4(lerp(throat, beam, _Beam), 1);
            }
            ENDHLSL
        }
    }
}
