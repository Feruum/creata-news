import {CreataBrand} from '@creata/brand/logo'
import styles from './cover-fallback.module.css'

export function NewspaperCoverFallback({number,archive=false}:{number:string;archive?:boolean}){
 return <span className={`${styles.paper}${archive?` ${styles.archive}`:''}`} aria-hidden='true'>
  <CreataBrand/>
  <span className={styles.number}>№{number}</span>
 </span>
}
