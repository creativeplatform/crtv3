import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
  buildSubgraphRequestHeaders,
  getSubgraphProviderMode,
  isGraphQlResponseSuccessful,
  resolveSubgraphEndpoints,
} from './creative-platform-proxy';

describe('creative-platform-proxy', () => {
  const env = process.env;

  beforeEach(() => {
    process.env = { ...env };
  });

  afterEach(() => {
    process.env = env;
  });

  it('defaults SUBGRAPH_PROVIDER_MODE to studio', () => {
    delete process.env.SUBGRAPH_PROVIDER_MODE;
    expect(getSubgraphProviderMode()).toBe('studio');
  });

  it('studio mode uses only Graph Studio URL when configured', () => {
    process.env.SUBGRAPH_PROVIDER_MODE = 'studio';
    process.env.GRAPH_STUDIO_CREATIVE_PLATFORM_URL =
      'https://gateway.thegraph.com/api/test/subgraphs/id/test';
    const endpoints = resolveSubgraphEndpoints('reality-eth');
    expect(endpoints).toEqual([process.env.GRAPH_STUDIO_CREATIVE_PLATFORM_URL]);
  });

  it('goldsky mode does not require Studio URL', () => {
    process.env.SUBGRAPH_PROVIDER_MODE = 'goldsky';
    delete process.env.GRAPH_STUDIO_CREATIVE_PLATFORM_URL;
    const endpoints = resolveSubgraphEndpoints('reality-eth');
    expect(endpoints.length).toBeGreaterThan(0);
    expect(endpoints[0]).toContain('goldsky.com');
  });

  it('treats GraphQL errors as unsuccessful', () => {
    expect(
      isGraphQlResponseSuccessful({
        errors: [{ message: 'deployment does not exist' }],
        data: null,
      }),
    ).toBe(false);
  });

  it('rejects null or non-object GraphQL payloads', () => {
    expect(isGraphQlResponseSuccessful(null)).toBe(false);
    expect(isGraphQlResponseSuccessful('error')).toBe(false);
  });

  it('accepts valid GraphQL data', () => {
    expect(isGraphQlResponseSuccessful({ data: { questions: [] } })).toBe(true);
  });

  describe('buildSubgraphRequestHeaders', () => {
    it('attaches Bearer token from GRAPH_API_KEY for gateway.thegraph.com', () => {
      process.env.GRAPH_API_KEY = 'graph-key-123';
      delete process.env.THE_GRAPH_API_KEY;
      const headers = buildSubgraphRequestHeaders(
        'https://gateway.thegraph.com/api/subgraphs/id/Bx7aTuBjtv6TtHCFT2H1Y5FddPaZVftV7ptiSRSPc25T',
      );
      expect(headers).toEqual({
        'Content-Type': 'application/json',
        Authorization: 'Bearer graph-key-123',
      });
    });

    it('falls back to THE_GRAPH_API_KEY when GRAPH_API_KEY is unset', () => {
      delete process.env.GRAPH_API_KEY;
      process.env.THE_GRAPH_API_KEY = 'the-graph-key-456';
      const headers = buildSubgraphRequestHeaders(
        'https://gateway-arbitrum.network.thegraph.com/api/subgraphs/id/Bx7aTuBjtv6TtHCFT2H1Y5FddPaZVftV7ptiSRSPc25T',
      );
      expect(headers).toEqual({
        'Content-Type': 'application/json',
        Authorization: 'Bearer the-graph-key-456',
      });
    });

    it('omits Authorization for Studio or non-gateway URLs', () => {
      process.env.GRAPH_API_KEY = 'graph-key-123';
      expect(
        buildSubgraphRequestHeaders(
          'https://api.studio.thegraph.com/query/3405/creative-platform/version/latest',
        ),
      ).toEqual({ 'Content-Type': 'application/json' });
      expect(
        buildSubgraphRequestHeaders('https://example.com/?next=gateway.thegraph.com'),
      ).toEqual({ 'Content-Type': 'application/json' });
    });

    it('attaches Goldsky Bearer token for goldsky.com endpoints', () => {
      process.env.GOLDSKY_API_KEY = 'goldsky-key-789';
      process.env.GRAPH_API_KEY = 'graph-key-123';
      const headers = buildSubgraphRequestHeaders(
        'https://api.goldsky.com/api/private/proj/subgraphs/reality-eth/1.0.0/gn',
      );
      expect(headers).toEqual({
        'Content-Type': 'application/json',
        Authorization: 'Bearer goldsky-key-789',
      });
    });
  });
});
