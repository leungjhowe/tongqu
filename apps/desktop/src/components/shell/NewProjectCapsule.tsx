import { ArrowUpRight, Plus } from "lucide-react";
import "@/styles/home.scss";

interface NewProjectCapsuleProps {
  onClick: () => void;
}

export default function NewProjectCapsule({ onClick }: NewProjectCapsuleProps) {
  return (
    <button type="button" onClick={onClick} title="新建项目" className="tq-new-project-card">
      <span className="tq-new-project-plus"><Plus size={23} strokeWidth={1.5} aria-hidden /></span>
      <span><strong>新建项目</strong><span>从空白画布开始</span></span>
      <ArrowUpRight size={17} aria-hidden />
    </button>
  );
}
