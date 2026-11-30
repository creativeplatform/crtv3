import { NextRequest, NextResponse } from 'next/server';

/** Legacy Orb QR link route is retired. Use POST /api/creator-profiles/link-lens instead. */
export async function POST(_request: NextRequest) {
  return NextResponse.json(
    {
      success: false,
      error:
        'Orb QR linking is retired. Connect your Lens profile via POST /api/creator-profiles/link-lens.',
    },
    { status: 410 },
  );
}
