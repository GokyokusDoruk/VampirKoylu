import { up } from "./i18n/index.tsx";

interface Props {
  name: string;
  src: string | null | undefined;
  size?: number;
  dim?: boolean;
}

export function Avatar({ name, src, size = 56, dim = false }: Props) {
  const style = { width: size, height: size, fontSize: size * 0.42 };
  return (
    <span className={`avatar${dim ? " dim" : ""}`} style={style} aria-hidden="true">
      {src ? <img src={src} alt="" /> : <span>{up(name.trim().charAt(0)) || "?"}</span>}
    </span>
  );
}
