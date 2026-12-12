#include "BHModelTar.h"
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#ifdef _WIN32
#include <direct.h>
#define MAKE_DIR(x) _mkdir(x)
#else
#include <sys/stat.h>
#define MAKE_DIR(x) mkdir(x,0700)
#endif

static int octal(const unsigned char *s, size_t len, uint64_t *out) {
    uint64_t result = 0;
    while (len && *s == ' ') { ++s; --len; }
    while (len && *s >= '0' && *s <= '7') {
        result = (result << 3) | (*s++ - '0');
        --len;
    }
    while (len && (*s == ' ' || !*s)) { ++s; --len; }
    *out = result;
    return len == 0;
}

static int safe_path(const char *p) {
    if (!*p || *p == '/' || strchr(p, '\\') || strchr(p, ':')) return 0;
    while (*p) {
        const char *slash = strchr(p, '/');
        size_t size = slash ? (size_t)(slash-p) : strlen(p);
        if (!size || (size == 1 && p[0] == '.') || (size == 2 && !memcmp(p,"..",2))) return 0;
        p += size;
        if (*p == '/') ++p;
    }
    return 1;
}

static int make_path(char *path, size_t base, int directory) {
    for (char *p = path + base; ; ++p) {
        if (*p != '/' && *p != 0) continue;
        char end = *p;
        if (end || directory) {
            *p = 0;
            int rc = MAKE_DIR(path);
            *p = end;
            if (rc && errno != EEXIST) return 0;
        }
        if (!end) return 1;
    }
}

static int pax_path(char *text, size_t n, char *path, size_t capacity) {
    char *p=text, *end=text+n;
    while (p < end) {
        size_t length=0;
        char *q=p;
        while (q<end && *q>='0' && *q<='9') {
            length=length*10+(unsigned)(*q++-'0');
            if(length>n) return 0;
        }
        if(q==p || q>=end || *q++!=' ' || length>(size_t)(end-p) || p+length<=q || p[length-1]!='\n') return 0;
        size_t value=(size_t)(p+length-1-q);
        if(value>=5 && !memcmp(q,"path=",5)) {
            if(value-5>=capacity || memchr(q+5,0,value-5)) return 0;
            memcpy(path,q+5,value-5);
            path[value-5]=0;
        }
        p+=length;
    }
    return 1;
}

const char *BHExtractModelTar(void *input, BHTarRead read_exact, const char *folder, const char *stage) {
    unsigned char header[512], buffer[65536];
    char nextName[1536]={0}, name[1536], path[4096];
    uint64_t total=0;
    size_t prefix=strlen(folder), base=strlen(stage);
    for(unsigned count=0;count<10000;++count) {
        if(read_exact(input,header,sizeof(header))) return "模型包读取中断";
        unsigned checksum=0;
        for(size_t j=0;j<512;++j) checksum+=header[j];
        if(!checksum) return NULL;
        for(size_t j=148;j<156;++j) checksum+=32-(int)header[j];
        uint64_t wanted,size;
        if(!octal(header+148,8,&wanted) || wanted!=checksum || !octal(header+124,12,&size)) return "模型包目录损坏";
        total+=size;
        if(total>480ULL*1024*1024) return "模型包展开大小异常";
        char type=(char)header[156];
        if(type=='L'||type=='x'||type=='g') {
            if(size>=sizeof(buffer) || read_exact(input,buffer,(size_t)size)) return "模型包元数据无效";
            buffer[size]=0;
            if(type=='L') {
                if(size>=sizeof(nextName)) return "模型文件名过长";
                memcpy(nextName,buffer,(size_t)size+1);
            } else if(type=='x' && !pax_path((char *)buffer,(size_t)size,nextName,sizeof(nextName))) return "模型包路径无效";
        } else {
            if(nextName[0]) {
                strcpy(name,nextName); nextName[0]=0;
            } else if(!memcmp(header+257,"ustar\0",6) && header[345]) {
                snprintf(name,sizeof(name),"%.*s/%.*s",155,(char *)header+345,100,(char *)header);
            } else snprintf(name,sizeof(name),"%.*s",100,(char *)header);
            const char *rel=name;
            if(!strncmp(rel,"./",2)) rel+=2;
            if(!safe_path(rel)) return "模型包路径无效";
            FILE *f=NULL;
            if(!strncmp(rel,folder,prefix) && (!rel[prefix] || rel[prefix]=='/') && (type=='5' || type=='0' || !type)) {
                int len=snprintf(path,sizeof(path),"%s/%s",stage,rel);
                if(len<0 || (size_t)len>=sizeof(path)) return "模型文件路径过长";
                while(len>0 && path[len-1]=='/') path[--len]=0;
                if(!make_path(path,base+1,type=='5')) return "无法创建模型目录";
                if(type!='5') {
                    f=fopen(path,"wb");
                    if(!f) return "无法创建模型文件";
                }
            }
            for(uint64_t left=size;left;) {
                size_t take=left>sizeof(buffer)?sizeof(buffer):(size_t)left;
                if(read_exact(input,buffer,take)) {
                    if(f) fclose(f);
                    return "模型包读取中断";
                }
                if(f && fwrite(buffer,1,take,f)!=take) {
                    int saved=errno;
                    fclose(f);
                    return saved==ENOSPC ? "设备存储空间不足" : "模型文件写入失败";
                }
                left-=take;
            }
            if(f && fclose(f)) return errno==ENOSPC ? "设备存储空间不足" : "无法保存模型文件";
        }
        size_t padding=(size_t)((512-size%512)%512);
        if(padding && read_exact(input,buffer,padding)) return "模型包结尾损坏";
    }
    return "模型包文件数异常";
}
