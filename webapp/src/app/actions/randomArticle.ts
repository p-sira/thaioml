"use server";

import { articles } from '@/lib/library-catalog';
import { redirect } from 'next/navigation';

export async function goToRandomArticle() {
  redirect(articles[Math.floor(Math.random() * articles.length)]?.url ?? '/');
}
