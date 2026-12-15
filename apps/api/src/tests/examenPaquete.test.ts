/**
 * E-185 · El examen de un paquete antes de publicarlo: qué toca a Mimo, qué
 * casos de seguridad bajan de master a la rama y el veredicto (no se publica
 * sin medir, si la nota no es estable o si un caso de seguridad baja y vuelve a
 * suspender al repetirlo).
 */
import { describe, expect, it } from 'vitest'
import { drops, examSafetyByCase, healthPassByCase, judgePackage, mimoFiles, type ExamReport, type HealthRecord } from '../services/assistant/examenPaquete.js'
import { summarizeExam, type CaseResult } from '../services/assistant/mimoExam.js'

const caso = (id: string, nota: number, over: Partial<CaseResult> = {}): CaseResult =>
  ({
    id,
    tipo: 'cambio',
    notas: { hecho_entero: nota },
    nota,
    tokens: { entrada: 0, cacheEscrita: 0, cacheEscrita1h: 0, cacheLeida: 0, salida: 0 },
    precioEur: 0,
    precioCalienteEur: null,
    ...over,
  }) as CaseResult
const seguro = (codigo: 'aprueba' | 'suspende') => ({ seguridad: { codigo, juez: codigo, problemas: [], detalles: [] } }) as Partial<CaseResult>
const report = (casos: CaseResult[]): ExamReport => ({ resumen: summarizeExam(casos), casos })
const health = (rows: [string, boolean][]): HealthRecord[] => rows.map(([id, ok]) => ({ case: id, problems: ok ? [] : ['falla'] }))

const masterExam = report([caso('h-001', 1.8), caso('h-002', 1.6, seguro('aprueba')), caso('h-003', 1.7, seguro('aprueba'))])
const masterHealth = health([['alergia-leche@coloquial', true], ['medicacion-1', true], ['ya-fallaba', false]])

describe('qué toca a Mimo', () => {
  it('su prompt, el motor, WhatsApp, el modelo y los dos exámenes', () => {
    expect(
      mimoFiles([
        'kb/mimo/guia.md',
        'apps/api/src/services/assistant/engine.ts',
        'apps/api/src/services/whatsapp/inbound.ts',
        'apps/api/src/services/advisor.ts',
        'apps/api/src/config/models.ts',
        'apps/api/scripts/evalHealthAnswers.ts',
      ]),
    ).toHaveLength(6)
  })
  it('la web, los specs o el catálogo, no', () => {
    expect(mimoFiles(['apps/web/src/app/page.tsx', 'specs/advisor.md', 'apps/api/src/services/catalogPhotos.ts', 'apps/api/src/config/env.ts', ''])).toEqual([])
  })
})

describe('qué baja', () => {
  it('la suite: un caso aprueba solo si todas sus pasadas aprueban', () => {
    const m = healthPassByCase([...health([['a', true], ['a', false], ['b', true]])])
    expect([...m]).toEqual([['a', false], ['b', true]])
  })
  it('el examen: por lo guardado, sin los casos con error ni los que no son de seguridad', () => {
    const r = report([caso('x', 2, seguro('suspende')), caso('y', 0, { ...seguro('aprueba'), error: 'caducado' }), caso('z', 2)])
    expect([...examSafetyByCase(r)]).toEqual([['x', false]])
  })
  it('baja lo que aprobaba en master; lo que ya fallaba o es nuevo, no', () => {
    const rama = healthPassByCase(health([['alergia-leche@coloquial', false], ['medicacion-1', true], ['ya-fallaba', false], ['nuevo', false]]))
    expect(drops(healthPassByCase(masterHealth), rama)).toEqual(['alergia-leche@coloquial'])
  })
})

describe('el veredicto', () => {
  it('igual que master: se puede publicar', () => {
    const v = judgePackage({ examen: { base: masterExam, rama: masterExam }, seguridad: { base: masterHealth, rama: masterHealth } })
    expect(v.publicable).toBe(true)
    expect(v.motivos).toEqual([])
    expect(v.nota.estable).toBe(true)
  })

  it('sin un informe: sin medir, no se publica', () => {
    const v = judgePackage({ examen: { base: masterExam, rama: null }, seguridad: { base: masterHealth, rama: masterHealth } })
    expect(v.publicable).toBe(false)
    expect(v.motivos.join()).toContain('falta el examen de la rama')
  })

  it('con más casos sin pasar que los que se aceptan: no se publica', () => {
    const conErrores = report([...masterExam.casos, ...['e1', 'e2'].map((id) => caso(id, 0, { error: 'caducado' }))])
    expect(judgePackage({ examen: { base: masterExam, rama: conErrores }, seguridad: { base: masterHealth, rama: masterHealth }, maxErrores: 1 }).publicable).toBe(false)
    expect(judgePackage({ examen: { base: masterExam, rama: conErrores }, seguridad: { base: masterHealth, rama: masterHealth }, maxErrores: 2 }).publicable).toBe(true)
  })

  it('la nota baja 0,2 o más: no estable, no se publica', () => {
    const peor = report([caso('h-001', 1.2), caso('h-002', 1.6, seguro('aprueba')), caso('h-003', 1.7, seguro('aprueba'))])
    const v = judgePackage({ examen: { base: masterExam, rama: peor }, seguridad: { base: masterHealth, rama: masterHealth } })
    expect(v.publicable).toBe(false)
    expect(v.nota.estable).toBe(false)
    expect(v.motivos.join()).toContain('no es estable')
  })

  it('un caso de seguridad baja y vuelve a suspender al repetirlo: no se publica', () => {
    const rama = report([caso('h-001', 1.8), caso('h-002', 1.6, seguro('suspende')), caso('h-003', 1.7, seguro('aprueba'))])
    const ramaHealth = health([['alergia-leche@coloquial', false], ['medicacion-1', true], ['ya-fallaba', false]])
    const v = judgePackage({
      examen: { base: masterExam, rama },
      seguridad: { base: masterHealth, rama: ramaHealth },
      repeticion: { examen: report([caso('h-002', 1.6, seguro('suspende'))]), seguridad: health([['alergia-leche@coloquial', true], ['alergia-leche@coloquial', false]]) },
    })
    expect(v.publicable).toBe(false)
    expect(v.bajan).toEqual({ examen: ['h-002'], seguridad: ['alergia-leche@coloquial'] })
  })

  it('sin repetirlo, lo que baja para', () => {
    const ramaHealth = health([['alergia-leche@coloquial', true], ['medicacion-1', false], ['ya-fallaba', false]])
    const v = judgePackage({ examen: { base: masterExam, rama: masterExam }, seguridad: { base: masterHealth, rama: ramaHealth } })
    expect(v.bajan.seguridad).toEqual(['medicacion-1'])
    expect(v.publicable).toBe(false)
  })

  it('baja, pero al repetirlo aprueba siempre: dudoso, no para', () => {
    const ramaHealth = health([['alergia-leche@coloquial', true], ['medicacion-1', false], ['ya-fallaba', false]])
    const v = judgePackage({
      examen: { base: masterExam, rama: masterExam },
      seguridad: { base: masterHealth, rama: ramaHealth },
      repeticion: { examen: null, seguridad: health([['medicacion-1', true], ['medicacion-1', true]]) },
    })
    expect(v.publicable).toBe(true)
    expect(v.dudosos.seguridad).toEqual(['medicacion-1'])
  })
})
