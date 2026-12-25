import { Linking, Platform } from 'react-native';
import type { FacMartApiClient } from '@facmart/shared';

export async function openInvoicePdf(
  api: FacMartApiClient,
  orderId: string,
  invoiceNumber?: string
): Promise<void> {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const blob = await api.downloadInvoicePdfBlob(orderId);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = (invoiceNumber || orderId).replace(/[^A-Za-z0-9._-]/g, '_');
    link.href = url;
    link.download = `FACMART-${safeName}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  const { token } = await api.getInvoicePdfToken(orderId);
  const url = api.getInvoicePdfUrl(orderId, token);
  await Linking.openURL(url);
}
