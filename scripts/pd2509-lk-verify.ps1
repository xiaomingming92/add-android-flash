# LK 补丁校验器（独立复算，不依赖闭源工具）
# 用法:
#   powershell -ExecutionPolicy Bypass -File lk-verify.ps1 -Orig lk_stock.img -Patched lk_xingc.img [-Cert2Len 1034]
# 输出:
#   - 两个文件的 sha256
#   - used 长度变化、插入点、cert2 是否原样保留
#   - payload 区（cert2 之前）中被改动的区段清单
# 原理:
#   补丁把 1034 字节的 cert2 整体后移 90 字节，并在其后追加 96 字节，
#   使后续内容整体 +96；因此以"尾部零填充长度差"确定位移 sh，
#   再用 sh 对齐后逐字节比对，即可得到真实的编辑区段。

param(
    [Parameter(Mandatory=$true)][string]$Orig,
    [Parameter(Mandatory=$true)][string]$Patched,
    [int]$Cert2Len = 1034
)

$src = @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
public static class LkVerify
{
    static string Hex(byte[] b){ return BitConverter.ToString(b).Replace("-","").ToLowerInvariant(); }
    static int TailZeros(byte[] x){ int c=0; for(int i=x.Length-1;i>=0&&x[i]==0;i--) c++; return c; }
    static bool SameRange(byte[] a,int ao,byte[] b,int bo,int len){
        if(ao<0||bo<0||ao+len>a.Length||bo+len>b.Length) return false;
        for(int i=0;i<len;i++) if(a[ao+i]!=b[bo+i]) return false;
        return true;
    }
    public static string Run(string op,string pp,int cert2Len)
    {
        byte[] a=File.ReadAllBytes(op), b=File.ReadAllBytes(pp);
        int endA=a.Length-TailZeros(a), endB=b.Length-TailZeros(b);
        int growth=endB-endA;
        var sb=new StringBuilder();
        sb.AppendLine("orig     sha256 = "+Hex(SHA256.Create().ComputeHash(a)));
        sb.AppendLine("patched  sha256 = "+Hex(SHA256.Create().ComputeHash(b)));
        sb.AppendLine("used     "+endA+" -> "+endB+"  (growth "+growth+")");
        int x=endA-1;
        while(x>=0 && a[x]==b[x+growth]) x--;
        int insertion=x+1, certAt=insertion-cert2Len;
        sb.AppendLine("payload end     0x"+endA.ToString("x"));
        sb.AppendLine("insertion       0x"+insertion.ToString("x"));
        sb.AppendLine("cert2 start     0x"+certAt.ToString("x")+"  (len "+cert2Len+")");
        sb.AppendLine("suffix identical at +"+growth+": "+(SameRange(a,insertion,b,insertion+growth,endA-insertion)?"YES":"NO"));
        sb.AppendLine("cert2 preserved (moved +90):        "+(SameRange(a,certAt,b,certAt+90,cert2Len)?"YES":"NO"));
        int i=0,total=0,runs=0; var lines=new List<string>();
        while(i<certAt)
        {
            if(a[i]!=b[i])
            {
                int s=i;
                while(i<certAt && a[i]!=b[i]) i++;
                runs++; total+=i-s;
                lines.Add(String.Format("  0x{0:x}..0x{1:x}  {2}B", s, i-1, i-s));
            }
            else i++;
        }
        sb.AppendLine("payload edits: "+runs+" runs / "+total+" bytes");
        foreach(var l in lines) sb.AppendLine(l);
        sb.AppendLine();
        sb.AppendLine("EXPECT: 5 runs / 526 bytes, growth +96, cert2 preserved=YES, suffix identical=YES");
        return sb.ToString();
    }
}
'@
Add-Type -TypeDefinition $src -Language CSharp
[LkVerify]::Run($Orig, $Patched, $Cert2Len)
