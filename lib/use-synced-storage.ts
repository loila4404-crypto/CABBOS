'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { saveUserData, getUserData } from './user-data'

// Хук для синхронизированного хранилища (localStorage + сервер)
export function useSyncedStorage<T>(
  key: string,
  initialValue: T,
  options?: {
    debounceMs?: number // Задержка перед сохранением на сервер (по умолчанию 500ms)
    syncOnMount?: boolean // Синхронизировать с сервером при монтировании (по умолчанию true)
  }
): [T, (value: T | ((prev: T) => T)) => void, boolean] {
  const { debounceMs = 500, syncOnMount = true } = options || {}
  
  const [value, setValue] = useState<T>(() => {
    if (typeof window === 'undefined') return initialValue
    
    try {
      const saved = localStorage.getItem(key)
      if (saved) {
        return JSON.parse(saved)
      }
    } catch (error) {
      console.error(`Ошибка загрузки ${key} из localStorage:`, error)
    }
    
    return initialValue
  })
  
  const [isLoading, setIsLoading] = useState(syncOnMount)
  const [isServerSynced, setIsServerSynced] = useState(false)
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const mountedRef = useRef(true)
  const keyRef = useRef(key)
  
  // Обновляем ref при изменении key
  useEffect(() => {
    keyRef.current = key
  }, [key])

  // Загружаем данные с сервера при монтировании
  useEffect(() => {
    mountedRef.current = true
    setIsServerSynced(false)
    
    if (!syncOnMount) {
      setIsLoading(false)
      setIsServerSynced(true)
      return
    }
    
    const loadFromServer = async () => {
      const token = localStorage.getItem('token')
      if (!token) {
        setIsLoading(false)
        setIsServerSynced(true)
        return
      }
      
      try {
        const serverData = await getUserData(key)
        if (mountedRef.current) {
          if (serverData !== null) {
            setValue(serverData)
            localStorage.setItem(key, JSON.stringify(serverData))
            console.log(`📥 ${key}: загружено с сервера`)
          } else {
            // Если на сервере нет данных, но есть в localStorage - сохраняем на сервер
            const localData = localStorage.getItem(key)
            if (localData) {
              try {
                const parsed = JSON.parse(localData)
                if (parsed && (Array.isArray(parsed) ? parsed.length > 0 : Object.keys(parsed).length > 0)) {
                  console.log(`📤 ${key}: локальные данные отправляем на сервер`)
                  await saveUserData(key, parsed)
                }
              } catch {
                // Игнорируем ошибку парсинга
              }
            }
          }
          setIsServerSynced(true)
        }
      } catch (error) {
        console.error(`Ошибка загрузки ${key} с сервера:`, error)
        setIsServerSynced(true) // Разрешаем сохранение даже при ошибке
      } finally {
        if (mountedRef.current) {
          setIsLoading(false)
        }
      }
    }
    
    loadFromServer()
    
    return () => {
      mountedRef.current = false
    }
  }, [key, syncOnMount])

  // Функция для установки значения
  const setValueAndSync = useCallback((newValue: T | ((prev: T) => T)) => {
    setValue((prev) => {
      const resolved = typeof newValue === 'function' 
        ? (newValue as (prev: T) => T)(prev) 
        : newValue
      
      // Сохраняем в localStorage сразу
      try {
        localStorage.setItem(keyRef.current, JSON.stringify(resolved))
      } catch (error) {
        console.error(`Ошибка сохранения ${keyRef.current} в localStorage:`, error)
      }
      
      // Отложенное сохранение на сервер (debounce)
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
      
      saveTimeoutRef.current = setTimeout(async () => {
        const token = localStorage.getItem('token')
        if (!token) return
        
        try {
          const success = await saveUserData(keyRef.current, resolved)
          if (success) {
            console.log(`✅ ${keyRef.current}: сохранено на сервер`)
          }
        } catch (error) {
          console.error(`Ошибка сохранения ${keyRef.current} на сервер:`, error)
        }
      }, debounceMs)
      
      return resolved
    })
  }, [debounceMs])

  // Очистка таймаута при размонтировании
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
    }
  }, [])

  return [value, setValueAndSync, isLoading]
}

// Хук для синхронизации настроек пользователя
export function useSyncedSettings<T extends Record<string, any>>(
  settingsKey: keyof T,
  initialValue: T[keyof T]
): [T[keyof T], (value: T[keyof T]) => void] {
  const [value, setValue] = useState<T[keyof T]>(() => {
    if (typeof window === 'undefined') return initialValue
    
    try {
      const saved = localStorage.getItem(settingsKey as string)
      if (saved) {
        // Для boolean значений
        if (saved === 'true') return true as T[keyof T]
        if (saved === 'false') return false as T[keyof T]
        return saved as T[keyof T]
      }
    } catch {
      // Игнорируем ошибку
    }
    
    return initialValue
  })

  const setValueAndSync = useCallback((newValue: T[keyof T]) => {
    setValue(newValue)
    
    try {
      localStorage.setItem(settingsKey as string, String(newValue))
    } catch {
      // Игнорируем ошибку
    }
    
    // Сохраняем на сервер
    const token = localStorage.getItem('token')
    if (token) {
      import('./user-data').then(({ saveUserSettings }) => {
        saveUserSettings({ [settingsKey]: newValue } as any).catch(console.error)
      })
    }
  }, [settingsKey])

  return [value, setValueAndSync]
}

