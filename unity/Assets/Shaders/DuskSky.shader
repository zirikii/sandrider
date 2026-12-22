Shader "Sandrider/DuskSky"
{
    Properties
    {
        [MainTexture] _BaseMap("Equirectangular sky", 2D) = "gray" {}
    }
    SubShader
    {
        Tags { "RenderType" = "Background" "Queue" = "Background" "PreviewType" = "Skybox" "RenderPipeline" = "UniversalPipeline" }

        Pass
        {
            ZWrite Off
            Cull Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #include "SandriderCommon.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
            CBUFFER_END

            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 dir : TEXCOORD0;
            };

            Varyings Vert(float4 positionOS : POSITION)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(positionOS.xyz);
                o.dir = positionOS.xyz;
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float3 d = normalize(i.dir);
                // The texture is authored with -z into the scene; Unity looks along +z.
                float2 uv = float2(atan2(-d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
                float3 c = SAMPLE_TEXTURE2D_LOD(_BaseMap, sampler_BaseMap, uv, 0).rgb;
                float mu = saturate(dot(d, _SandSunDir.xyz));
                c *= 1.0 + 0.5 * pow(mu, 24.0);
                c += float3(9.0, 5.6, 2.6) * smoothstep(0.99935, 0.9997, mu);
                return half4(c, 1);
            }
            ENDHLSL
        }
    }
}
