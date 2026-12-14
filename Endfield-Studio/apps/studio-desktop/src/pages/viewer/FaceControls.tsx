import { type PointerEvent, useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import { FEATURED_EXPRESSIONS } from '../../viewer/faceRig';
import type { Binding } from '../../viewer/cutscene/binding';
import type { CutsceneController } from '../../viewer/cutscene/controller';

export function FaceControls({
  model,
  story,
  index,
}: {
  model: Binding;
  story?: CutsceneController;
  index?: number;
}) {
  const { t } = useTranslation();
  const [, redraw] = useReducer((n) => n + 1, 0);
  const face = model.face;
  if (!face && !model.faceUnavailable) return null;
  const pinned = !!story && index !== undefined && story.voiceActor === index;
  const active = face?.active || pinned;
  const change = (fn: () => void) => {
    fn();
    redraw();
  };
  const direction = (x: number, y: number) => {
    if (!face) return;
    face.x = Math.min(1, Math.max(-1, x));
    face.y = Math.min(1, Math.max(-1, y));
    redraw();
  };
  const aimPointer = (e: PointerEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    direction(((e.clientX - r.left) * 2) / r.width - 1, 1 - (2 * (e.clientY - r.top)) / r.height);
  };
  const titles = new Map(FEATURED_EXPRESSIONS.map((v) => [v.id, t(v.labelKey)]));
  const quick = ['normala', 'happym', 'angrym', 'sadm', 'surprisedsa', 'shya'].filter((name) =>
    face?.names.includes(name),
  );
  const label = (name: string) => titles.get(name) ?? name;
  return (
    <details name="catalog-tools" className="cs-light cs-face">
      <summary data-active={!!active}>{t('live.face')}</summary>
      {!face ? (
        <div>
          <small>{t('live.unavailable')}</small>
        </div>
      ) : (
        <div>
          <div className="cf-row">
            <strong>{t('live.expression')}</strong>
            <button
              disabled={!active}
              onClick={() =>
                change(() => {
                  face.release();
                  if (pinned && story) story.voiceActor = undefined;
                })
              }
            >
              {t('live.release')}
            </button>
          </div>
          {quick.length > 0 && (
            <div className="cf-quick">
              {quick.map((e) => (
                <button
                  key={e}
                  aria-pressed={face.expression === e}
                  onClick={() =>
                    change(() => {
                      face.expression = face.expression === e ? '' : e;
                    })
                  }
                  title={label(e)}
                >
                  {label(e).replace(/\s+([AB] )?\([SML]\)$/, '')}
                </button>
              ))}
            </div>
          )}
          <select
            aria-label={t('live.expression')}
            value={face.expression}
            onChange={(e) =>
              change(() => {
                face.expression = e.target.value;
              })
            }
          >
            <option value="">{t('viewer.expr.followClip')}</option>
            {face.names.map((name) => (
              <option key={name} value={name}>
                {label(name)}
              </option>
            ))}
          </select>
          {face.expression && (
            <label>
              {t('live.strength')}
              <output>{Math.round(face.strength * 100)}%</output>
              <input
                type="range"
                value={face.strength}
                min="0"
                max="1"
                step=".01"
                onChange={(e) =>
                  change(() => {
                    face.strength = e.target.valueAsNumber;
                  })
                }
              />
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={face.blink}
              onChange={(e) =>
                change(() => {
                  face.blink = e.target.checked;
                })
              }
            />
            {t('viewer.expr.autoBlink')}
          </label>
          {face.hasGaze && (
            <>
              <strong>{t('live.gaze')}</strong>
              <div className="cf-quick">
                {(['auto', 'lens', 'manual'] as const).map((mode) => (
                  <button
                    key={mode}
                    disabled={mode === 'lens' && !face.head}
                    aria-pressed={face.gaze === mode}
                    onClick={() =>
                      change(() => {
                        face.gaze = mode;
                      })
                    }
                  >
                    {t('live.' + mode)}
                  </button>
                ))}
              </div>
              {face.gaze === 'manual' && (
                <button
                  className="cf-pad"
                  aria-label={t('live.aim')}
                  title={t('live.aim')}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    aimPointer(e);
                  }}
                  onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) aimPointer(e);
                  }}
                  onDoubleClick={() => direction(0, 0)}
                  onKeyDown={(e) => {
                    if (e.key === 'Home' || e.key === 'Enter') direction(0, 0);
                    else if (e.key.startsWith('Arrow'))
                      direction(
                        face.x +
                          Number(e.key === 'ArrowRight') * 0.1 -
                          Number(e.key === 'ArrowLeft') * 0.1,
                        face.y +
                          Number(e.key === 'ArrowUp') * 0.1 -
                          Number(e.key === 'ArrowDown') * 0.1,
                      );
                    else return;
                    e.stopPropagation();
                    e.preventDefault();
                  }}
                >
                  <span style={{ left: 50 + face.x * 46 + '%', top: 50 - face.y * 41 + '%' }} />
                </button>
              )}
              {face.gaze !== 'auto' && face.head && (
                <label>
                  {t('live.turn')}
                  <output>{Math.round(face.turn * 100)}%</output>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step=".01"
                    value={face.turn}
                    onChange={(e) =>
                      change(() => {
                        face.turn = e.target.valueAsNumber;
                      })
                    }
                  />
                </label>
              )}
            </>
          )}
          {face.vowels.length > 0 && (
            <>
              <div className="cf-row">
                <strong>{t('live.mouth')}</strong>
                <select
                  aria-label={t('live.vowel')}
                  value={face.vowel}
                  onChange={(e) =>
                    change(() => {
                      face.vowel = e.target.value;
                    })
                  }
                >
                  {face.vowels.map((v) => (
                    <option key={v} value={v}>
                      {v.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <label>
                {t('live.open')}
                <output>{Math.round(face.mouth * 100)}%</output>
                <input
                  type="range"
                  value={face.mouth}
                  min="0"
                  max="1"
                  step=".01"
                  onChange={(e) =>
                    change(() => {
                      face.mouth = e.target.valueAsNumber;
                    })
                  }
                />
              </label>
              {story && (
                <label title={t('live.syncHint')}>
                  <input
                    type="checkbox"
                    checked={pinned}
                    onChange={(e) =>
                      change(() => {
                        story.voiceActor = e.target.checked ? index : undefined;
                      })
                    }
                  />
                  {t('live.sync')}
                </label>
              )}
            </>
          )}
        </div>
      )}
    </details>
  );
}
