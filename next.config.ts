import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["googleapis", "exceljs", "bcryptjs"],
};

export default nextConfig;
