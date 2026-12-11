declare module "mammoth/mammoth.browser" {
  type ConversionMessage = { type: string; message: string };
  export function convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<{
    value: string;
    messages: ConversionMessage[];
  }>;
}
