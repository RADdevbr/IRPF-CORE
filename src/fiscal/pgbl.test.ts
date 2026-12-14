import { describe, it, expect } from 'vitest'
import { computeIrpfm, calcSalarioAnual, inssNoAjuste, MESES_NO_AJUSTE, type CalcParams } from './irpfm.js'
import { FIELDS } from './fontes.js'
import { simularPgbl, cargaTotal } from './pgbl.js'

function makeVals(over: Record<string, number> = {}): Record<string, number> {
  const v: Record<string, number> = {}
  FIELDS.forEach((f) => {
    v[f.key] = 0
    if (f.ir) v[f.ir] = 0
  })
  return { ...v, ...over }
}

const params = (vals: Record<string, number>, over: Partial<CalcParams> = {}): CalcParams => ({
  vals: makeVals(vals),
  ndep: 0,
  cdbA: null,
  red: false,
  aliqEmp: 0,
  limR: 0.34,
  ...over,
})

describe('simularPgbl — com o imposto mínimo', () => {
  it('o teto é 12% dos rendimentos da declaração, sem o 13º', () => {
    const r = simularPgbl(params({ salario: 266667 }))
    expect(r.rendimentos).toBeCloseTo(r.atual.declaracao.rendimentos, 2)
    expect(r.teto).toBeCloseTo(r.rendimentos * 0.12, 2)
    expect(r.rendimentos).toBeLessThan(266667)
  })

  it('abaixo de R$ 600 mil não há mínimo: a economia do IRPF fica toda', () => {
    const r = simularPgbl(params({ salario: 266667 }))
    expect(r.atual.liquido).toBe(0)
    expect(r.economiaIrpf).toBeGreaterThan(0)
    expect(r.voltaNoMinimo).toBeCloseTo(0, 2)
    expect(r.economia).toBeCloseTo(r.economiaIrpf, 2)
  })

  it('quem paga IRPFM perde a economia: o mínimo sobe o que o IRPF cai', () => {
    const r = simularPgbl(params({ salario: 266667, divBR: 900000 }))
    expect(r.atual.liquido).toBeGreaterThan(0)
    expect(r.economiaIrpf).toBeGreaterThan(0)
    expect(r.comTeto.liquido - r.atual.liquido).toBeCloseTo(r.economiaIrpf, 2)
    expect(r.economia).toBeCloseTo(0, 2)
    expect(r.voltaNoMinimo).toBeCloseTo(r.economiaIrpf, 2)
  })

  it('com IRRF de dividendo acima do mínimo, a restituição é que encolhe', () => {
    const p = params({ salario: 266667, divBR: 900000, divBR_ir: 60000 })
    const r = simularPgbl(p)
    expect(r.economia).toBeCloseTo(0, 2)
    expect(cargaTotal(r.comTeto, p.vals)).toBeCloseTo(cargaTotal(r.atual, p.vals), 2)
  })

  it('a restituição nunca passa do IRRF de dividendo retido', () => {
    const p = params({ salario: 266667, divBR: 900000, divBR_ir: 10 })
    const atual = computeIrpfm(p)
    const carga = cargaTotal(atual, p.vals)
    expect(carga).toBeGreaterThanOrEqual(atual.irpfDevido + atual.irDefinitivo - 10 - 1e-6)
  })

  it('aporte que já passou do teto não tem o que economizar', () => {
    const r = simularPgbl(params({ salario: 266667 }, { deducoes: { previdenciaPrivada: 50000 } }))
    expect(r.falta).toBe(0)
    expect(r.economia).toBe(0)
  })

  it('quem começa no simplificado precisa de um mínimo de aporte para a conta mexer', () => {
    const p = params({ salario: 266667 })
    const r = simularPgbl(p)
    expect(r.atual.declaracao.escolhido.nome).toBe('simplificado')
    expect(r.aporteMinimoUtil).toBeGreaterThan(0)
    const abaixo = simularPgbl({ ...p, deducoes: { previdenciaPrivada: r.aporteMinimoUtil - 50 } })
    const acima = simularPgbl({ ...p, deducoes: { previdenciaPrivada: r.aporteMinimoUtil + 50 } })
    expect(cargaTotal(abaixo.atual, p.vals)).toBeCloseTo(cargaTotal(r.atual, p.vals), 2)
    expect(cargaTotal(acima.atual, p.vals)).toBeLessThan(cargaTotal(r.atual, p.vals))
  })
})

describe('computeIrpfm — férias no ajuste', () => {
  it('o terço de férias entra no ajuste; só o 13º fica de fora', () => {
    const c = computeIrpfm(params({ salario: 266667 }))
    const sc = calcSalarioAnual(266667, 0)
    expect(c.declaracao.rendimentos).toBeCloseTo(sc.rendMensal * MESES_NO_AJUSTE, 2)
    expect(c.irDefinitivo).toBeCloseTo(sc.ir13, 6)
  })

  it('o INSS do ajuste conta o mês de férias com o terço, e não o 13º', () => {
    const sc = calcSalarioAnual(266667, 0)
    const c = computeIrpfm(params({ salario: 266667 }))
    expect(c.declaracao.deducoesAceitas.previdenciaOficial).toBeCloseTo(inssNoAjuste(sc), 2)
    expect(inssNoAjuste(sc)).toBeGreaterThanOrEqual(sc.inssMensal * 12 - 1e-6)
  })
})
