import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return { name: "TripSplit", short_name: "TripSplit", description: "Group trip expenses, split fairly. Personal spending stays private.", start_url: "/dashboard", display: "standalone", background_color: "#f6f1e8", theme_color: "#0d5b63",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }, { src: "/apple-icon", sizes: "180x180", type: "image/png" }] };
}
