import { AoVivoAvisosService } from './ao-vivo-avisos.service';
import { AoVivoMotor } from './ao-vivo-motor';
import { MemoriaSalaAoVivoStore } from './ao-vivo-test-support';

jest.mock('../turma/tarefas/tarefas-progresso', () => ({
  alunosAtivos: jest.fn().mockResolvedValue([{ id: 10 }, { id: 11 }]),
}));

describe('AoVivoAvisosService', () => {
  function montar() {
    const notificacoes = { notify: jest.fn().mockResolvedValue(2) };
    const avisos = { lerGrupo: jest.fn().mockResolvedValue(undefined) };
    const motor = new AoVivoMotor(new MemoriaSalaAoVivoStore(), {
      gravar: jest.fn(),
    } as never);
    const service = new AoVivoAvisosService(
      { manager: {} } as never,
      notificacoes as never,
      avisos as never,
      motor,
    );
    return { service, notificacoes, avisos, motor };
  }

  it('sala aberta avisa os alunos da turma uma vez, com a chave da sala', async () => {
    const { service, notificacoes } = montar();
    await service.salaAberta({ id: 4, empresa_id: 2 } as never, 's1', 'Senhas');
    expect(notificacoes.notify).toHaveBeenCalledWith([
      expect.objectContaining({
        usuarioId: 10,
        groupKey: 'sala-ao-vivo:s1',
        mode: 'once',
        link: '/inicio',
      }),
      expect.objectContaining({ usuarioId: 11, groupKey: 'sala-ao-vivo:s1' }),
    ]);
  });

  it('falha ao avisar não derruba a sala', async () => {
    const { service, notificacoes } = montar();
    notificacoes.notify.mockRejectedValueOnce(new Error('banco fora'));
    await expect(
      service.salaAberta({ id: 4, empresa_id: 2 } as never, 's1', 'x'),
    ).resolves.toBeUndefined();
  });

  it('sala encerrada deixa o aviso lido para todos', async () => {
    const { service, avisos } = montar();
    await service.salaEncerrada('s1');
    expect(avisos.lerGrupo).toHaveBeenCalledWith('sala-ao-vivo:s1');
  });
});
