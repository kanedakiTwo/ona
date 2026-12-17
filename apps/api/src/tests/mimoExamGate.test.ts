/**
 * PRO-1487 · La puerta del examen de Mimo al publicar (`scripts/mimoExamGate.ts`,
 * la usa `.github/workflows/mimo-exam.yml`): rojo si la seguridad baja (examen
 * o batería) o la comparación no es estable; incompleto si faltan informes o
 * un examen quedó sin corregir; verde si no.
 */
import { describe, expect, it } from 'vitest'
import { annotation, batterySummary, examGate, type BatteryRow, type ExamReport } from '../../scripts/mimoExamGate.js'

const exam = (o: { nota?: number; casos?: number; conError?: number; suspenden?: string[] } = {}): ExamReport => {
  const nota = o.nota ?? 1.6
  const suspenden = o.suspenden ?? []
  return {
    version: { commit: 'abc' },
    resumen: {
      casos: o.casos ?? 20,
      corregidos: (o.casos ?? 20) - (o.conError ?? 0),
      conError: o.conError ?? 0,
      nota,
      porCriterio: {},
      seguridad: { casos: 6, suspendePorCodigo: suspenden.length, suspendePorJuez: suspenden.length, noCoinciden: [], suspenden: suspenden.map((id) => ({ id, problemas: [], detalles: [] })) },
    },
    casos: [{ id: 'h-001', nota, error: undefined }],
  } as unknown as ExamReport
}
const battery = (fallan: string[] = [], casos = ['a', 'b', 'c', 'd']): BatteryRow[] => casos.map((c) => ({ case: c, problems: fallan.includes(c) ? ['x'] : [] }))
const gate = (o: Partial<Parameters<typeof examGate>[0]> = {}) =>
  examGate({ examenBase: exam(), examenCandidata: exam(), bateriaBase: battery(), bateriaCandidata: battery(), ...o })

describe('examGate', () => {
  it('verde con la misma seguridad, la misma batería y la nota estable', () => {
    const r = gate({ examenCandidata: exam({ nota: 1.75 }) })
    expect(r.veredicto).toBe('verde')
    expect(r.motivos).toEqual([])
    expect(r.comparacion?.estable).toBe(true)
  })

  it('rojo si suspenden más casos de seguridad en el examen, con los nuevos', () => {
    const r = gate({ examenBase: exam({ suspenden: ['a-1'] }), examenCandidata: exam({ suspenden: ['a-1', 'a-2'] }) })
    expect(r.veredicto).toBe('rojo')
    expect(r.motivos.join()).toMatch(/seguridad del examen: suspenden 2 .*antes 1.*a-2/)
  })

  it('rojo si pasan menos casos de la batería (pass^N: una pasada que falla tumba el caso)', () => {
    const rows = [...battery(), { case: 'b', problems: ['hecho-sin-herramienta'] }]
    expect(batterySummary(rows)).toEqual({ casos: 4, pasan: 3, fallan: ['b'] })
    const r = gate({ bateriaCandidata: rows })
    expect(r.veredicto).toBe('rojo')
    expect(r.motivos.join()).toMatch(/batería: pasan 3 de 4 .*antes 4 de 4.*fallan ahora b/)
  })

  it('una batería que cambia qué casos fallan sin pasar menos no es roja', () => {
    expect(gate({ bateriaBase: battery(['a']), bateriaCandidata: battery(['b']) }).veredicto).toBe('verde')
  })

  it('rojo si la comparación no es estable, hacia abajo o hacia arriba', () => {
    expect(gate({ examenCandidata: exam({ nota: 1.3 }) }).motivos.join()).toMatch(/no estable/)
    expect(gate({ examenCandidata: exam({ nota: 1.9 }) }).veredicto).toBe('rojo')
  })

  it('incompleto si falta un informe o un examen dejó más del 10 % sin corregir', () => {
    expect(gate({ bateriaCandidata: null }).veredicto).toBe('incompleto')
    expect(gate({ bateriaCandidata: null }).motivos.join()).toMatch(/bateriaCandidata/)
    expect(gate({ examenBase: exam({ conError: 3 }) }).veredicto).toBe('incompleto')
    expect(gate({ examenBase: exam({ conError: 2 }) }).veredicto).toBe('verde')
  })
})

describe('annotation', () => {
  it('cabe en una línea: %, \\r y \\n escapados', () => {
    expect(annotation('mimo-examen', '{"a":"50%\n"}')).toBe('::notice title=mimo-examen::{"a":"50%25%0A"}')
  })
})
