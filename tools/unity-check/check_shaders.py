#!/usr/bin/env python3
"""Compiles every pass of unity/Assets/Shaders with DXC against real URP sources.

Needs DXC and a checkout of github.com/Unity-Technologies/Graphics (6000.0/staging):
  python check_shaders.py --dxc /path/to/dxc --graphics /path/to/Graphics
This is a stand-in for Unity's own compiler (FXC for D3D11), not a replacement.
"""
import argparse
import itertools
import re
import subprocess
import sys
import tempfile
from pathlib import Path

SHADERS = Path(__file__).resolve().parents[2] / "unity" / "Assets" / "Shaders"
PLATFORM = ["SHADER_API_D3D11=1", "UNITY_VERSION=60000087", "SHADER_TARGET=35", "UNITY_COMPILER_DXC=1",
            "UNITY_REVERSED_Z=1", "UNITY_UV_STARTS_AT_TOP=1"]
VARIANTS = [[], ["_MAIN_LIGHT_SHADOWS_CASCADE=1", "_ADDITIONAL_LIGHTS=1", "_SHADOWS_SOFT=1"],
            ["_MAIN_LIGHT_SHADOWS=1", "_ADDITIONAL_LIGHTS=1", "_FORWARD_PLUS=1"]]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dxc", required=True)
    ap.add_argument("--graphics", required=True)
    args = ap.parse_args()
    failed = passed = 0
    for path in sorted(SHADERS.glob("*.shader")):
        src = path.read_text()
        assert src.count("{") == src.count("}"), f"{path.name}: unbalanced braces"
        shared = "\n".join(re.findall(r"HLSLINCLUDE(.*?)ENDHLSL", src, re.S))
        for body in re.findall(r"HLSLPROGRAM(.*?)ENDHLSL", src, re.S):
            code = shared + body
            variants = VARIANTS if "multi_compile" in code else VARIANTS[:1]
            for stage, defs in itertools.product(("vertex", "fragment"), variants):
                entry = re.search(rf"#pragma {stage} (\w+)", code).group(1)
                clean = re.sub(r"^\s*#pragma .*$", "", code, flags=re.M)
                with tempfile.NamedTemporaryFile("w", suffix=".hlsl", dir=SHADERS) as f:
                    f.write(clean)
                    f.flush()
                    cmd = [args.dxc, "-T", ("vs" if stage == "vertex" else "ps") + "_6_0", "-E", entry, "-I", args.graphics, "-HV", "2018",
                           "-Wno-everything", "-Fo", "/dev/null", f.name]
                    for d in PLATFORM + defs + [f"SHADER_STAGE_{stage.upper()}=1"]:
                        cmd += ["-D", d]
                    r = subprocess.run(cmd, capture_output=True, text=True)
                if r.returncode:
                    failed += 1
                    print(f"FAIL {path.name} {entry} {defs}\n{r.stderr[:1500]}")
                else:
                    passed += 1
    print(f"shaders: {passed} stage variants compiled, {failed} failed")
    sys.exit(bool(failed))


if __name__ == "__main__":
    main()
