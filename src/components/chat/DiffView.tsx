"use client";

interface DiffViewProps {
  filePath: string;
  oldString: string;
  newString: string;
}

export default function DiffView({ filePath, oldString, newString }: DiffViewProps) {
  const oldLines = oldString.split("\n");
  const newLines = newString.split("\n");

  return (
    <div className="my-1 rounded-md overflow-hidden border border-gray-700/50">
      <div className="bg-[#2d333b] px-3 py-1.5 text-xs text-gray-400 font-mono flex items-center gap-2">
        <span className="text-yellow-400">✏️</span>
        <span>{filePath}</span>
      </div>
      <div className="bg-[#0d1117] overflow-x-auto">
        <table className="w-full border-collapse font-mono text-xs">
          <tbody>
            {oldLines.map((line, i) => (
              <tr key={`old-${i}`} className="bg-red-900/30">
                <td className="text-gray-600 text-right px-2 py-0 select-none w-10 align-top">
                  {i + 1}
                </td>
                <td className="text-red-300 px-1 py-0 select-none w-4 align-top">−</td>
                <td className="text-red-300 whitespace-pre-wrap break-all px-2 py-0">
                  {line}
                </td>
              </tr>
            ))}
            {newLines.map((line, i) => (
              <tr key={`new-${i}`} className="bg-green-900/30">
                <td className="text-gray-600 text-right px-2 py-0 select-none w-10 align-top">
                  {i + 1}
                </td>
                <td className="text-green-300 px-1 py-0 select-none w-4 align-top">+</td>
                <td className="text-green-300 whitespace-pre-wrap break-all px-2 py-0">
                  {line}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
