// Billboard dust and mist: soft against geometry, scattering sunlight through thin edges.
Shader "Sandrider/VolumetricDust"
{
    Properties
    {
        [MainTexture] _BaseMap("Sprite", 2D) = "white" {}
        _Intensity("Intensity", Range(0, 8)) = 1
        _Scatter("Sun scatter", Range(0, 3)) = 1.5
        _Softness("Soft fade distance", Range(0.05, 8)) = 1.6
        _HazeAmount("Distance haze", Range(0, 1)) = 1
        [Enum(UnityEngine.Rendering.BlendMode)] _DstBlend("Destination blend", Float) = 10
    }
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" "IgnoreProjector" = "True" }

        Pass
        {
            Name "Dust"
            Tags { "LightMode" = "UniversalForward" }
            Blend SrcAlpha [_DstBlend]
            ZWrite Off
            Cull Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex Vert
            #pragma fragment Frag
            #include "SandriderCommon.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"

            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                float _Intensity;
                float _Scatter;
                float _Softness;
                float _HazeAmount;
                float _DstBlend;
            CBUFFER_END

            TEXTURE2D(_BaseMap); SAMPLER(sampler_BaseMap);

            struct Attributes
            {
                float4 positionOS : POSITION;
                float4 color : COLOR;
                float2 uv : TEXCOORD0;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float4 color : COLOR;
                float2 uv : TEXCOORD0;
                float3 positionWS : TEXCOORD1;
                float eyeDepth : TEXCOORD2;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.eyeDepth = -TransformWorldToView(o.positionWS).z;
                o.color = v.color;
                o.uv = v.uv;
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float4 t = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv);
                float scene = LinearEyeDepth(SampleSceneDepth(GetNormalizedScreenSpaceUV(i.positionCS)), _ZBufferParams);
                float alpha = t.a * i.color.a * saturate((scene - i.eyeDepth) / _Softness);
                float3 color = t.rgb * i.color.rgb * _Intensity;
                float3 ray = normalize(i.positionWS - _WorldSpaceCameraPos);
                float toward = pow(saturate(dot(ray, _SandSunDir.xyz)), 3.0);
                color += i.color.rgb * float3(1.25, 0.72, 0.36) * toward * (1.0 - alpha * 0.7) * _Scatter;
                color = lerp(color, ApplyHaze(color, i.positionWS), _HazeAmount);
                return half4(color, alpha);
            }
            ENDHLSL
        }
    }
}
