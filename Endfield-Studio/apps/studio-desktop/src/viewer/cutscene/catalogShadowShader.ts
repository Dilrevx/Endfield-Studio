/** Hardware linear depth comparison can combine adjacent taps. Integrate a
 * radius-2.5 triangle over each texel, then group six weights into three pairs.
 * The 2D product needs just nine lookups, including the sub-texel offset. */
export const catalogShadowShader = /* glsl */ `
#if defined(CATALOG_PCF) && defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && defined(SHADOWMAP_TYPE_PCF)
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
uniform float catalogWorldTexel;

float tentArea(float x) {
    float tail = max(2.5 - abs(x), 0.0);
    float area = tail * tail / 12.5;
    return x < 0.0 ? area : 1.0 - area;
}

void tentAxis(float fraction, out vec3 weights, out vec3 offsets) {
    float left = 0.0;
    for (int i = 0; i < 3; i++) {
        float mid = float(i * 2 - 2);
        float right = tentArea(mid + 1.0 - fraction);
        weights[i] = right - left;
        offsets[i] = mid + 0.5 - (tentArea(mid - fraction) - left) / max(weights[i], 1e-6);
        left = right;
    }
}

float catalogOcclusion(vec3 world, vec3 normal, vec3 toLight) {
    if (!receiveShadow) return 1.0;
    float grazing = clamp(1.0 + dot(normal, toLight), 0.1, 1.0);
    vec3 offset = 3.0 * catalogWorldTexel * grazing * (toLight + 2.0 * normal);
    vec3 uvz = (directionalShadowMatrix[0] * vec4(world + offset, 1.0)).xyz;
    if (any(lessThanEqual(uvz.xy, vec2(0.0))) || any(greaterThanEqual(uvz, vec3(1.0)))) return 1.0;
    vec2 size = directionalLightShadows[0].shadowMapSize;
    vec2 point = uvz.xy * size;
    vec2 anchor = floor(point + 0.5);
    vec3 wx, wy, dx, dy;
    tentAxis(point.x - anchor.x, wx, dx);
    tentAxis(point.y - anchor.y, wy, dy);
    float visibility = 0.0;
    for (int j = 0; j < 3; ++j) {
        for (int i = 0; i < 3; ++i) {
            vec2 uv = (anchor + vec2(dx[i], dy[j])) / size;
            visibility += wx[i] * wy[j] * texture(directionalShadowMap[0], vec3(uv, max(uvz.z, 0.0)));
        }
    }
    return visibility;
}
#else
float catalogOcclusion(vec3 world, vec3 normal, vec3 toLight) { return getShadowMask(); }
#endif
`;
