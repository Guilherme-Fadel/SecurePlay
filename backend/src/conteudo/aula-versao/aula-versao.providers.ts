import { DataSource } from 'typeorm';
import { AulaVersao } from './aula-versao.entity';

export const aulaVersaoProviders = [
  {
    provide: 'AULA_VERSAO_REPOSITORY',
    useFactory: (dataSource: DataSource) =>
      dataSource.getRepository(AulaVersao),
    inject: ['DATA_SOURCE'],
  },
];
