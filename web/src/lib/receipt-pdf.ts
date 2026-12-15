/**
 * View / print / download for a receipt PDF, given how to fetch it with the right login (admin or lab).
 * `inline` asks the server for a PDF the browser shows instead of downloading.
 */
export function pdfActions(fetchPdf: (receiptId: string, inline: boolean) => Promise<Blob>) {
  return {
    async download(r: { id: string; receiptNumber: string }): Promise<void> {
      const url = URL.createObjectURL(await fetchPdf(r.id, false));
      const a = document.createElement("a");
      a.href = url;
      a.download = `MDPathLab-Receipt-${r.receiptNumber}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    /** Opens the PDF in a new tab. The tab is opened before the fetch so the browser doesn't block it as a pop-up. */
    async view(r: { id: string }): Promise<void> {
      const tab = window.open("", "_blank");
      try {
        const url = URL.createObjectURL(await fetchPdf(r.id, true));
        if (tab) tab.location.href = url;
        else window.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (err) {
        tab?.close();
        throw err;
      }
    },

    /** Opens the browser's print dialog for the PDF, without leaving the page. */
    async print(r: { id: string }): Promise<void> {
      const url = URL.createObjectURL(await fetchPdf(r.id, true));
      const frame = document.createElement("iframe");
      frame.style.position = "fixed";
      frame.style.width = "0";
      frame.style.height = "0";
      frame.style.border = "0";
      frame.src = url;
      frame.onload = () => {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
        setTimeout(() => {
          frame.remove();
          URL.revokeObjectURL(url);
        }, 60_000);
      };
      document.body.appendChild(frame);
    },
  };
}
