import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { backendConfigurationError, getBackendUrl } from '@/lib/backend-url';

export async function POST(req: Request) {
  try {
    const { userId, getToken } = await auth();
    
    if (!userId) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const backendUrl = getBackendUrl();
    if (!backendUrl) return new NextResponse(backendConfigurationError, { status: 503 });

    const token = await getToken({ template: 'jwt-ask-library' });
    const body = await req.json();

    const response = await fetch(`${backendUrl}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Backend error:", response.status, errorText);
      return new NextResponse("Backend API Error", { status: response.status });
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    console.error("[CHAT_ERROR]", error);
    return new NextResponse("Internal Error", { status: 500 });
  }
}
