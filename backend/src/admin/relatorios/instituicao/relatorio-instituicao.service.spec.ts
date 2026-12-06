import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { AdminAuditService } from '../../admin-audit.service';
import { RelatorioInstituicaoService } from './relatorio-instituicao.service';

type Chamada = { sql: string; params: unknown[] };

function montar(
  empresa: Record<string, unknown> | null = { id: 7, nome: 'Escola A' },
) {
  const chamadas: Chamada[] = [];
  const query = jest.fn((sql: string, params: unknown[] = []) => {
    chamadas.push({ sql, params });
    if (sql.startsWith('SELECT id, nome FROM empresa'))
      return Promise.resolve(empresa ? [empresa] : []);
    if (sql.startsWith('SELECT empresa_id FROM usuario'))
      return Promise.resolve(params[0] === 1 ? [{ empresa_id: 7 }] : [{}]);
    return Promise.resolve([]);
  });
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const service = new RelatorioInstituicaoService(
    { query } as unknown as DataSource,
    auditoria as unknown as AdminAuditService,
  );
  return { service, chamadas, auditoria };
}

describe('RelatorioInstituicaoService', () => {
  const now = new Date('2026-12-06T15:00:00Z');

  it('admin sem escola: 404', async () => {
    const { service } = montar();
    await expect(service.empresaDoAdministrador(2)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.empresaDoAdministrador(1)).resolves.toBe(7);
  });

  it('mês fechado (relatório mensal por e-mail): só aquele mês, nada do seguinte', async () => {
    const { service, chamadas } = montar();
    const r = await service.relatorioDoMes(7, '2026-11');
    expect(r.meses).toBe(1);
    expect(r.porMes.map((m) => m.mes)).toEqual(['2026-11']);
    expect(r.inicio).toBe('2026-11-01');
    expect(r.fim).toBe('2026-11-30');
    const datas = chamadas
      .slice(1)
      .flatMap((c) => c.params)
      .filter((p): p is Date => p instanceof Date)
      .map((d) => d.getTime());
    const inicio = new Date('2026-11-01T03:00:00Z').getTime();
    const fim = new Date('2026-12-01T03:00:00Z').getTime();
    expect(Math.min(...datas)).toBe(inicio);
    expect(Math.max(...datas)).toBe(fim - 1);
  });

  it('escola inexistente: 404 sem consultar os dados', async () => {
    const { service, chamadas } = montar(null);
    await expect(service.relatorio(99, 6, now)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(chamadas).toHaveLength(1);
  });

  it('toda consulta fica presa à escola e ao período, sem travas nem nomes de alunos', async () => {
    const { service, chamadas } = montar();
    const r = await service.relatorio(7, 6, now);
    expect(r.porMes.map((m) => m.mes)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    const dados = chamadas.slice(1);
    expect(dados).toHaveLength(8);
    const inicio = new Date('2026-07-01T03:00:00Z').getTime();
    for (const { sql, params } of dados) {
      expect(params).toContain(7);
      expect(sql).not.toMatch(/FOR SHARE|LOCK IN SHARE MODE|FOR UPDATE/i);
      expect(sql).not.toMatch(/u\.name|nickname|username|email|nome_aluno/);
      if (/turma_desafio/.test(sql))
        expect(params).toEqual([7, '2026-07-01', '2026-12-06']);
      else if (!/FROM turma t\s/.test(sql) && !/FROM usuario u\s/.test(sql))
        expect(
          params.some((p) => p instanceof Date && p.getTime() === inicio),
        ).toBe(true);
    }
  });

  it('planilha registra a exportação na auditoria da escola, sem dados pessoais', async () => {
    const { service, auditoria } = montar();
    const arquivo = await service.planilha(7, 1, 3);
    expect(arquivo.nome).toMatch(
      /^relatorio-escola-3-meses-\d{4}-\d{2}-\d{2}\.csv$/,
    );
    expect(arquivo.conteudo.startsWith('﻿')).toBe(true);
    expect(auditoria.registrar).toHaveBeenCalledWith({
      empresaId: 7,
      atorId: 1,
      acao: 'relatorio.exportado',
      alvoTipo: 'relatorio',
      detalhes: {
        tipo: 'instituicao',
        meses: 3,
        linhas: 3,
        dados_pessoais: false,
      },
    });
  });
});
