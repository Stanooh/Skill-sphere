import { NextResponse } from 'next/server';
import { isNetworkError, NETWORK_ERROR_MESSAGE } from './network';

export function apiError(message: string, status: number, ...errors: unknown[]) {
  if (errors.some(isNetworkError)) {
    return NextResponse.json({ error: NETWORK_ERROR_MESSAGE }, { status: 503 });
  }
  return NextResponse.json({ error: message }, { status });
}
