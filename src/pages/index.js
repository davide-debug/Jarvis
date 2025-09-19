import dynamic from "next/dynamic";
const JarvisDemo = dynamic(() => import("../components/JarvisDemo"), { ssr: false });
export default function Home() { return <JarvisDemo />; }
