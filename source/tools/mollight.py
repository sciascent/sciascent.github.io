"""mollight.py: the light on the structures. build.py runs 3Dmol.js through apply() when it puts it into Structure studio; the library in
src/vendor stays as it was published.

3Dmol.js lights a surface with one lamp and nothing else. Here every pixel gets a softer lamp that reaches round the edges, a small
highlight, and a rim: on a dark page the edge of a thing glows a little in its own colour, on a light page it deepens. What is
see-through is clearer in the middle than at its edge, as glass is. Colours keep their hue, so elements and chains read as before."""

LIT = r"""
vec3 glassLit( vec3 c, vec3 n, vec3 l, vec3 v, vec3 page ) {
    float nv = clamp( dot( n, v ), 0.0, 1.0 );
    float soft = clamp( dot( n, l ) * 0.7 + 0.3, 0.0, 1.0 );
    float rim = pow( 1.0 - nv, 2.2 );
    float shine = pow( max( dot( n, normalize( l + v + vec3( -0.5, 0.75, 0.0 ) ) ), 0.0 ), 42.0 );
    vec3 body = c * ( 0.12 + 0.86 * soft );
    vec3 onDark = body * ( 0.94 - 0.3 * rim ) + mix( c, vec3( 1.0 ), 0.3 ) * rim * 0.95 + vec3( shine * 0.34 );
    vec3 onLight = mix( body * 1.03, c * c * 0.7, rim * 0.66 ) + vec3( shine * 0.4 );
    return min( mix( onLight, onDark, step( dot( page, vec3( 0.3, 0.59, 0.11 ) ), 0.5 ) ), vec3( 1.0 ) );
}
float glassEdge( float a, vec3 n, vec3 v ) {
    return a > 0.985 ? a : mix( a * 0.86, min( 1.0, a * 1.7 + 0.12 ), pow( 1.0 - clamp( abs( dot( n, v ) ), 0.0, 1.0 ), 1.8 ) );
}
"""


def _js(s):
    return s.replace("\\", "\\\\").replace("\n", "\\n").replace('"', '\\"')


def apply(js):
    def put(old, new, n):
        nonlocal js
        old, new = _js(old), _js(new)
        assert js.count(old) == n, f"3Dmol.js is not as expected ({js.count(old)} times instead of {n}): {old[:90]}"
        js = js.replace(old, new)

    # ribbons, surfaces and other meshes: the light is worked out for each pixel instead of each corner
    # (two shaders: one side lit, both sides lit)
    put("    gl_FragColor = vec4( vec3 ( 1.0 ), opacity );\n\n    #ifndef WIREFRAME\n    if ( gl_FrontFacing )\n       gl_FragColor.xyz *= vLightFront;\n    else\n       gl_FragColor.xyz *= vLightBack;\n    #endif\n",
        "    vec3 eye = normalize( -mvPosition.xyz );\n    vec3 nrm = normalize( vNormalE );\n    if ( dot( nrm, eye ) < 0.0 ) nrm = -nrm;\n", 1)
    put("    gl_FragColor = gl_FragColor * vec4( color, opacity );\n\n    if(fogNear",
        "    gl_FragColor = vec4( glassLit( color, nrm, normalize( vLightE ), eye, fogColor ), glassEdge( opacity * opacity, nrm, eye ) );\n\n    if(fogNear", 1)
    put("varying vec3 vLightFront;\nvarying vec3 vLightBack;\n\nvarying vec3 vColor;\nvarying vec4 mvPosition;\n\n//DEFINEFRAGCOLOR\n",
        "varying vec3 vNormalE;\nvarying vec3 vLightE;\n\nvarying vec3 vColor;\nvarying vec4 mvPosition;\n\n//DEFINEFRAGCOLOR\n" + LIT, 1)
    put("varying vec3 vLightFront;\nvarying vec3 vLightBack;\nvarying vec4 mvPosition;\n\nvoid main() {",
        "varying vec3 vNormalE;\nvarying vec3 vLightE;\nvarying vec4 mvPosition;\n\nvoid main() {", 1)
    put("    vLightFront = vec3( 0.0 );\n    vLightBack = vec3( 0.0 );\n", "", 1)
    put("    vec3 directionalLightWeightingBack = vec3( max( -dotProduct, 0.0 ) );\n", "", 1)
    put("    vLightFront += directionalLightColor[ 0 ] * directionalLightWeighting;\n    vLightBack += directionalLightColor[ 0 ] * directionalLightWeightingBack;\n",
        "    vNormalE = transformedNormal;\n    vLightE = dirVector * directionalLightColor[ 0 ];\n", 1)

    a = _js("varying vec3 vLightFront;\nvarying vec3 vColor;\nvarying vec4 mvPosition;\n\n\n//DEFINEFRAGCOLOR\n")
    assert js.count(a) == 1
    i = js.index(a); j = js.index("uniforms:", i); one = js[i:j]          # the shader lit on one side, from its colours to its end
    def swap(old, new):
        nonlocal one
        old, new = _js(old), _js(new)
        assert one.count(old) == 1, f"3Dmol.js is not as expected: {old[:90]}"
        one = one.replace(old, new)
    swap("varying vec3 vLightFront;\nvarying vec3 vColor;\nvarying vec4 mvPosition;\n\n\n//DEFINEFRAGCOLOR\n", "varying vec3 vNormalE;\nvarying vec3 vLightE;\nvarying vec3 vColor;\nvarying vec4 mvPosition;\n\n\n//DEFINEFRAGCOLOR\n" + LIT)
    swap("    gl_FragColor = vec4( vec3 ( 1.0 ), opacity );\n\n    #ifndef WIREFRAME\n    gl_FragColor.xyz *= vLightFront;\n    #endif\n", "    vec3 eye = normalize( -mvPosition.xyz );\n    vec3 nrm = normalize( vNormalE );\n    if ( dot( nrm, eye ) < 0.0 ) nrm = -nrm;\n    vec3 color = vColor;\n")
    swap("    vColor *= shadowFactor;\n", "    color *= shadowFactor;\n")
    swap("    gl_FragColor = gl_FragColor * vec4( vColor, opacity );\n", "    gl_FragColor = vec4( glassLit( color, nrm, normalize( vLightE ), eye, fogColor ), glassEdge( opacity * opacity, nrm, eye ) );\n")
    swap("varying vec3 vColor;\nvarying vec3 vLightFront;\nvarying vec4 mvPosition;\n", "varying vec3 vColor;\nvarying vec3 vNormalE;\nvarying vec3 vLightE;\nvarying vec4 mvPosition;\n")
    swap("    vLightFront = vec3( 0.0 );\n", "")
    swap("    vLightFront += directionalLightColor[ 0 ] * directionalLightWeighting;\n", "    vNormalE = transformedNormal;\n    vLightE = dirVector * directionalLightColor[ 0 ];\n")
    js = js[:i] + one + js[j:]

    # balls
    put("varying vec3 vLight;\nvarying vec3 center;\n\n#ifdef SHADED\nuniform highp sampler2D shading;\n#endif\n\n//DEFINEFRAGCOLOR\n", "varying vec3 vLight;\nvarying vec3 center;\n\n#ifdef SHADED\nuniform highp sampler2D shading;\n#endif\n\n//DEFINEFRAGCOLOR\n" + LIT, 1)
    put("    float dotProduct = dot( norm, vLight );\n    vec3 directionalLightWeighting = vec3( max( dotProduct, 0.0 ) );\n    vec3 vLight = directionalLightColor[ 0 ] * directionalLightWeighting;\n    vec3 color = vLight*vColor;\n",
        "    vec3 color = glassLit( vColor, norm, normalize( vLight ), normalize( mix( vec3( 0.0, 0.0, 1.0 ), -normalize( cameraPos ), 0.5 ) ), fogColor );\n", 1)
    # sticks
    put("#ifdef SHADED\nuniform highp sampler2D shading;\n#endif\n\n//DEFINEFRAGCOLOR\n\n//cylinder-ray", "#ifdef SHADED\nuniform highp sampler2D shading;\n#endif\n\n//DEFINEFRAGCOLOR\n" + LIT + "\n//cylinder-ray", 1)
    put("    float dotProduct = dot( norm, vLight );\n    vec3 light = vec3( max( dotProduct, 0.0 ) );\n    color *= light;\n", "    color = glassLit( color, norm, normalize( vLight ), -v, fogColor );\n", 1)
    return js.replace("/* 3Dmol.js 2.5.5, BSD-3-Clause, https://3dmol.org */", "/* 3Dmol.js 2.5.5, BSD-3-Clause, https://3dmol.org; the light on surfaces, balls and sticks changed for SciAscent (tools/mollight.py) */", 1)
