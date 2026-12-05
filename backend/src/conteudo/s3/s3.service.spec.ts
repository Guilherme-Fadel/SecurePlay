import { ConfigService } from '@nestjs/config';
import { S3Service } from './s3.service';
import { MEDIA_KEY_PREFIXES, isMediaKey } from './upload-policy';

describe('S3 generatePresignedGetUrl', () => {
  it('nunca assina backups/ nem caminhos com . ou ..', async () => {
    const service = new S3Service(
      new ConfigService({ S3_BUCKET_NAME: 'test-media' }),
    );
    const assinar = jest
      .spyOn(service as never, 'signGetUrl')
      .mockResolvedValue('https://signed.example/x');
    for (const key of [
      'backups/mysql/x.sql.gz.enc',
      'modulos/1/../../backups/x',
      './backups/x',
      'modulos//a.png',
      '',
    ])
      await expect(service.generatePresignedGetUrl(key)).rejects.toThrow();
    expect(assinar).not.toHaveBeenCalled();
    await expect(
      service.generatePresignedGetUrl('modulos/1/aulas/2/pages/1.png'),
    ).resolves.toBe('https://signed.example/x');
  });
});

describe('S3 image references', () => {
  const service = new S3Service(
    new ConfigService({ S3_BUCKET_NAME: 'test-media' }),
  );
  const sign = jest
    .spyOn(service, 'generatePresignedGetUrl')
    .mockResolvedValue('https://signed.example/image');
  beforeEach(() => sign.mockClear());

  it('preserves local paths, external URLs and null', async () => {
    for (const source of [
      null,
      '/challenges/test.png',
      'https://cdn.example/test.png',
    ]) {
      expect(await service.resolveImageUrl(source)).toBe(source);
    }
    expect(sign).not.toHaveBeenCalled();
  });
  it('signs keys from the configured bucket', async () => {
    expect(
      await service.resolveImageUrl('s3://test-media/challenges/test.png'),
    ).toBe('https://signed.example/image');
    expect(sign).toHaveBeenCalledWith('challenges/test.png');
  });
  it('recusa backups/ e chaves fora dos prefixos de mídia', async () => {
    for (const source of [
      's3://test-media/backups/mysql/2026-12-05.sql.gz.enc',
      's3://test-media/backups/mysql/2026-12-05.manifest.json',
      's3://test-media/outro/arquivo.png',
      's3://test-media/challenges/../backups/x.enc',
      's3://test-media/challenges/',
      's3://test-media//challenges/a.png',
    ])
      await expect(service.resolveImageUrl(source)).rejects.toThrow();
    expect(sign).not.toHaveBeenCalled();
    for (const prefixo of MEDIA_KEY_PREFIXES)
      expect(isMediaKey(`${prefixo}a.png`)).toBe(true);
  });

  it('rejects other buckets and empty keys', async () => {
    await expect(
      service.resolveImageUrl('s3://other/test.png'),
    ).rejects.toThrow();
    await expect(service.resolveImageUrl('s3://test-media/')).rejects.toThrow();
    expect(sign).not.toHaveBeenCalled();
  });

  it('resolves company logos only within the company and keeps legacy URLs', async () => {
    const ownKey = 'empresas/4/logo-1234567890abcdef12345678.webp';
    const otherKey = 'empresas/5/logo-1234567890abcdef12345678.webp';
    expect(await service.resolveCompanyLogoUrl(4, ownKey)).toBe(
      'https://signed.example/image',
    );
    expect(sign).toHaveBeenCalledWith(ownKey);
    sign.mockClear();
    expect(await service.resolveCompanyLogoUrl(4, otherKey)).toBeNull();
    expect(
      await service.resolveCompanyLogoUrl(4, 'empresas/4/other.webp'),
    ).toBeNull();
    expect(
      await service.resolveCompanyLogoUrl(4, 'https://cdn.example/logo.png'),
    ).toBe('https://cdn.example/logo.png');
    expect(sign).not.toHaveBeenCalled();
  });
});

describe('S3 signed GET cache', () => {
  it('reuses one signed URL for repeated and concurrent reads', async () => {
    const service = new S3Service(
      new ConfigService({ S3_BUCKET_NAME: 'test-media' }),
    );
    const signer = jest
      .spyOn(
        service as unknown as {
          signGetUrl: (key: string, expiresIn: number) => Promise<string>;
        },
        'signGetUrl',
      )
      .mockResolvedValue('https://signed.example/stable-image');

    const urls = await Promise.all([
      service.generatePresignedGetUrl('ui/image.png'),
      service.generatePresignedGetUrl('ui/image.png'),
    ]);
    const nextUrl = await service.generatePresignedGetUrl('ui/image.png');

    expect(urls).toEqual([
      'https://signed.example/stable-image',
      'https://signed.example/stable-image',
    ]);
    expect(nextUrl).toBe('https://signed.example/stable-image');
    expect(signer).toHaveBeenCalledTimes(1);
  });

  it('keeps signatures with different expirations isolated', async () => {
    const service = new S3Service(
      new ConfigService({ S3_BUCKET_NAME: 'test-media' }),
    );
    const signer = jest
      .spyOn(
        service as unknown as {
          signGetUrl: (key: string, expiresIn: number) => Promise<string>;
        },
        'signGetUrl',
      )
      .mockImplementation((_key, expiresIn) =>
        Promise.resolve(`https://signed.example/image?ttl=${expiresIn}`),
      );

    await service.generatePresignedGetUrl('ui/image.png', 900);
    await service.generatePresignedGetUrl('ui/image.png', 3600);

    expect(signer).toHaveBeenCalledTimes(2);
  });
});

const inputOf = (send: jest.Mock) =>
  (send.mock.calls as [{ input: unknown }][])[0][0].input;

describe('S3 object operations', () => {
  const setup = () => {
    const service = new S3Service(
      new ConfigService({ S3_BUCKET_NAME: 'test-media' }),
    );
    const send = jest.fn();
    (service as unknown as { s3Client: { send: jest.Mock } }).s3Client = {
      send,
    };
    return { service, send };
  };

  it('reads an object into a Buffer', async () => {
    const { service, send } = setup();
    send.mockResolvedValue({
      Body: {
        transformToByteArray: () => Promise.resolve(Uint8Array.from([1, 2, 3])),
      },
    });
    const body = await service.getObjectBuffer('collectibles/tmp/a.png');
    expect(body).toEqual(Buffer.from([1, 2, 3]));
    expect(inputOf(send)).toEqual({
      Bucket: 'test-media',
      Key: 'collectibles/tmp/a.png',
    });
  });

  it('writes a Buffer with content type and cache control', async () => {
    const { service, send } = setup();
    send.mockResolvedValue({});
    const body = Buffer.from([1, 2, 3]);
    await service.putObject('collectibles/a.png', body, 'image/png');
    expect(inputOf(send)).toEqual({
      Bucket: 'test-media',
      Key: 'collectibles/a.png',
      Body: body,
      ContentType: 'image/png',
      CacheControl: 'private, max-age=3600, stale-while-revalidate=86400',
    });
  });

  it('putObject sets ContentDisposition only when given', async () => {
    const { service, send } = setup();
    send.mockResolvedValue({});
    await service.putObject(
      'collectibles/a.svg',
      Buffer.from([1]),
      'image/svg+xml',
      'attachment',
    );
    expect(inputOf(send)).toMatchObject({ ContentDisposition: 'attachment' });
  });

  it('deletes an object', async () => {
    const { service, send } = setup();
    send.mockResolvedValue({});
    await service.deleteObject('collectibles/tmp/a.png');
    expect(inputOf(send)).toEqual({
      Bucket: 'test-media',
      Key: 'collectibles/tmp/a.png',
    });
  });
  it('builds the s3:// reference for the configured bucket', () => {
    const { service } = setup();
    expect(service.toS3Uri('collectibles/a.png')).toBe(
      's3://test-media/collectibles/a.png',
    );
  });
});

describe('S3 endpoint', () => {
  const config = (extra: Record<string, string> = {}) =>
    new ConfigService({
      S3_BUCKET_NAME: 'test-media',
      AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'AKIATEST',
      AWS_SECRET_ACCESS_KEY: 'secret',
      ...extra,
    });

  it('signs reads and uploads on the AWS dualstack host', async () => {
    const service = new S3Service(config());
    const read = await service.generatePresignedGetUrl('ui/image.png');
    const upload = await service.generatePresignedUploadPost(
      'collectibles/a.png',
      'image/png',
      1024,
    );
    expect(new URL(read).host).toBe(
      'test-media.s3.dualstack.us-east-1.amazonaws.com',
    );
    expect(new URL(upload.url).host).toBe(
      'test-media.s3.dualstack.us-east-1.amazonaws.com',
    );
  });

  it('keeps the regular host when disabled or with a custom endpoint', async () => {
    const plain = new S3Service(config({ S3_DUALSTACK: 'false' }));
    expect(
      new URL(await plain.generatePresignedGetUrl('ui/image.png')).host,
    ).toBe('test-media.s3.us-east-1.amazonaws.com');
    const r2 = new S3Service(
      config({ S3_ENDPOINT: 'https://account.r2.cloudflarestorage.com' }),
    );
    expect(new URL(await r2.generatePresignedGetUrl('ui/image.png')).host).toBe(
      'test-media.account.r2.cloudflarestorage.com',
    );
  });
});
