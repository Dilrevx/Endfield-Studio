import type { MeshEffectProperties } from './meshEffectMaterial';

interface EffectSlots {
  st?: Record<string, number[]>;
  keywords?: string[];
}

/** Warfarin mesh-effect slots, shared by character attachments and motion props. */
export function catalogEffectProperties(
  source: EffectSlots,
  f: Record<string, number> = {},
  c: Record<string, number[]> = {},
): MeshEffectProperties {
  const keywords = source.keywords ?? [];
  const scales: Record<string, number[]> = {};
  const offsets: Record<string, number[]> = {};
  for (const [name, key] of [
    ['_MainTex', 'Qxgo'],
    ['_MaskTex', 'Qwge'],
    ['_BlendTex', 'Qi98'],
    ['_DisturbTex1', 'Qqh5'],
  ]) {
    const st = source.st?.[key] ?? [1, 1, 0, 0];
    scales[name] = st.slice(0, 2);
    offsets[name] = st.slice(2, 4);
  }
  return {
    floats: {
      _UseMask: Number(keywords.includes('Quyb')),
      _UseMainTexAsAlpha: f.Qn6n,
      _UseMaskTexAsAlpha: f.Qrzb,
      _MaskScreenSpace: Number(keywords.includes('Q4ex') && c.Qjap?.[3] === 1 && f.Qhvg > 0.5),
      _MaskWorldY: f.Q56w,
      _MaskDepthScale: f.Q76j,
      _MaskViewSpace: f.Qxsg,
      _UseFresnel: Number(keywords.includes('Qgw2')),
      _FresnelBias: f.Qqgf,
      _FresnelPower: f.Q1pp,
      _FresnelFlip: f.Q371,
      _FresnelAffectOpacity: f.Q2lh,
      _TintColorAlpha: f.Q3d1,
      _TintColorIntensity: f.Qxtu,
      _CullMode: f.Qmbv,
      _BlendMode: f.Qvm7,
      _ZWrite: f.Qero,
      _VertCameraOffset: f.Qfex,
      _UseBlend: Number(keywords.includes('Q74c')),
      _UseDisturb: Number(keywords.includes('Qnxx')),
      _DisturbTex1Normal: 1,
      _DisturbUIntensity1: f.Q48p,
      _MainTexUseDisturb: f.Q085,
      _MaskTexUseDisturb: f.Qeej,
      _BlendTexUseDisturb: f.Qnxm,
    },
    colors: {
      _TintColor: c.Q431,
      _FresnelColor: c.Q3ya,
      _MainTexUVSpeed: c.Qcna,
      _MainTexUVRotateMat: c.Qvvb,
      _MaskTexUVSpeed: c.Qvfi,
      _MaskTexUVRotateMat: c.Q4kw,
      _BlendTint: c.Qecw,
      _BlendTexUVSpeed: c.Qd98,
      _BlendTexUVRotateMat: c.Qd14,
      _DisturbUVSpeed1: c.Qe7t,
      _DisturbUVRotateMat1: c.Qza2,
    },
    scales,
    offsets,
  };
}
